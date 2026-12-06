// 文件工作进程里跑的循环（06 第 3.2 节）：从输入读一行一个请求，用 LocalFileOps 执行，回一行响应。
// 输入输出和备份目录由 main.ts 传进来，这里不碰全局的 process，测试可以直接喂。
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import type { BlobStore } from '@product/contracts';
import { integer, object, parseJson, type BlobRef } from '@product/protocol';
import { fromSystemError } from '../file-common.js';
import { LocalFileOps } from '../file-ops.js';
import { commitOp, stageOp } from './stage.js';
import { READY_LINE, encodeLine, workerRequestSchema, type WorkerResponse } from './wire.js';

/** 删除前的备份：写进备份目录，文件名是内容的 sha256；真正存进大块内容的是服务端（工作进程没有大块内容库）。 */
class StagedBackups implements BlobStore {
  readonly #dir: string;

  constructor(dir: string) {
    this.#dir = dir;
  }

  // 暂存本来就是原样的字节，opts.copy 在服务端真正入库时才有意义，这里不用
  async put(data: Uint8Array | AsyncIterable<Uint8Array>, mime: string): Promise<BlobRef> {
    if (!(data instanceof Uint8Array)) throw new TypeError('备份只收整块字节');
    const hash = createHash('sha256').update(data).digest('hex');
    await mkdir(this.#dir, { recursive: true });
    await writeFile(join(this.#dir, hash), data);
    return { hash, size: data.length, mime };
  }

  stage(): never {
    throw new TypeError('工作进程不用暂存写入');
  }

  open(): never {
    throw new TypeError('工作进程不读大块内容');
  }
}

const idOnly = object({ id: integer({ min: 0 }) }, { unknownKeys: 'ignore' });

export interface WorkerIo { input: Readable; output: Writable; backupDir: string }

/** 跑到输入结束、手上的请求都回完为止。 */
export async function runFileWorker(io: WorkerIo): Promise<void> {
  const blobs = new StagedBackups(io.backupDir);
  const ops = new LocalFileOps({ blobs });
  let chain: Promise<void> = Promise.resolve();
  const send = (response: WorkerResponse): void => {
    io.output.write(encodeLine(response));
  };
  io.output.write(`${READY_LINE}\n`);
  for await (const line of createInterface({ input: io.input, crlfDelay: Infinity })) {
    if (line.trim() === '') continue;
    const checked = parseJson(line, workerRequestSchema);
    if (!checked.ok) {
      // 不是 JSON、或没有 id 的，没法回，丢掉；有 id 的告诉服务端哪里不合格
      const named = parseJson(line, idOnly);
      if (named.ok) send({ id: named.value.id, result: { ok: false, error: 'io_error', message: `请求不合格：${checked.issues.map((issue) => issue.message).join('；')}` } });
      continue;
    }
    const request = checked.value;
    // 按到达的先后一个一个做：同一个 Agent 的两条文件调用不会交错（先写后读读得到），响应也按这个顺序回
    chain = chain.then(async (): Promise<void> => {
      try {
        const context = {
          // 工作进程只做文件操作，边界已经在启动时由系统沙箱定死；这几个字段只是类型要求
          agentId: 'agt_worker' as const, rootTaskId: 'tsk_worker' as const, toolCallId: 'tcl_worker' as const, workspace: request.workspace,
          boundary: { mode: 'workspace_auto' as const, sandbox: 'enforce' as const, extraWritable: [], extraReadable: [] },
        };
        const result = request.phase === 'stage'
          ? await stageOp(request.op, request.workspace, blobs)
          : request.phase === 'commit'
            ? await commitOp(request.op, request.workspace, blobs)
            : await ops.execute(request.op, context);
        send({ id: request.id, result });
      } catch (error) {
        send({ id: request.id, result: fromSystemError(error, request.workspace) });
      }
    });
  }
  await chain;
}
