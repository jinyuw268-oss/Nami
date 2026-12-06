// Cycle running in the file work process (06 Section 3.2): Read a request from input line, use LocalFileOps Execute, back to the line.
// Enter output and backup directory by main.ts Pass it in. It's not the whole place.process The test can feed directly.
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

/** Delete backup: Write in the backup directory, the filename is the content sha256; the real big content is in the service side (no big content library for work processes).*/
class StagedBackups implements BlobStore {
  readonly #dir: string;

  constructor(dir: string) {
    this.#dir = dir;
  }

  // The only way to get the money is to get the money.opts.copy It's only meaningful when the service is actually in the library. It's not necessary.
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

/** Run till the input is over, and the requests are answered.*/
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
      // No, it's not.JSON Or not.id No, I can't. Throw it away. Yeah.id And tell the service where it's not.
      const named = parseJson(line, idOnly);
      if (named.ok) send({ id: named.value.id, result: { ok: false, error: 'io_error', message: `请求不合格：${checked.issues.map((issue) => issue.message).join('；')}` } });
      continue;
    }
    const request = checked.value;
    // One by one: the same.Agent The two files are not staggered (written and read) and the response is returned in this order.
    chain = chain.then(async (): Promise<void> => {
      try {
        const context = {
          // Work process only file operations, the boundary is already being determined by the system sandbox at startup; these fields are only type requirements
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
