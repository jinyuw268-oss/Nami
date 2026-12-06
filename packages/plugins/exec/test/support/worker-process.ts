// 文件工作进程的进程内替身：把 runFileWorker 接在两根管子上，装成 SandboxedProcess 交给 FileWorkerSession / FileWorkerExecutor。
// 不起真进程、不进系统沙箱：测的是服务端这一侧的会话、重启、备份入库；真进程真沙箱的那条在 file-worker-real.test.ts。
import { createInterface } from 'node:readline';
import { PassThrough, Writable } from 'node:stream';
import type { LaunchRequest, RunExit, SandboxedProcess, SandboxLauncher, SandboxSupport } from '@product/contracts';
import type { RunId } from '@product/protocol';
import { FAKE_SANDBOX_SUPPORT } from '@product/testkit';
import { READY_LINE } from '../../src/file-worker/wire.js';
import { runFileWorker } from '../../src/file-worker/worker.js';

const EXITED: Extract<RunExit, { kind: 'exited' }> = { kind: 'exited', exitCode: 0, signal: null, durationMs: 0, killed: 'no', sandbox: 'enforce', denials: [], leftovers: [], reaped: 0 };

async function* silence(): AsyncGenerator<Uint8Array> {
  // 没有错误输出
}

export class InProcessWorker implements SandboxedProcess {
  readonly runId: RunId;
  readonly stdout: AsyncIterable<Uint8Array>;
  readonly stderr: AsyncIterable<Uint8Array> = silence();
  readonly stdin: WritableStream<Uint8Array>;
  readonly exited: Promise<RunExit>;
  readonly #input = new PassThrough();
  readonly #output = new PassThrough();
  #finish: (result: RunExit) => void = () => undefined;
  stopped = 0;

  /** 收到的请求行数（静音模式下用来知道请求到了）。 */
  received = 0;

  constructor(runId: RunId, backupDir: string, mute: boolean) {
    this.runId = runId;
    this.stdout = this.#output;
    this.stdin = Writable.toWeb(this.#input);
    this.exited = new Promise<RunExit>((resolve) => { this.#finish = resolve; });
    if (mute) {
      // 静音：只发 ready、收请求但不回，直到被停或崩
      this.#output.write(`${READY_LINE}\n`);
      createInterface({ input: this.#input }).on('line', () => { this.received += 1; }).on('close', () => { this.#output.end(); this.#finish(EXITED); });
      return;
    }
    // 不等：循环跑到输入结束，随后输出管收尾、exited 落定；循环里的错误不该有，有就让 exited 带着非零退出码落定
    void runFileWorker({ input: this.#input, output: this.#output, backupDir }).then(
      () => { this.#output.end(); this.#finish(EXITED); },
      () => { this.#output.end(); this.#finish({ ...EXITED, exitCode: 1 }); },
    );
  }

  async stop(): Promise<void> {
    this.stopped += 1;
    this.#input.end();
    await this.exited;
  }

  /** 模拟工作进程崩了：输出断掉、退出码非零，写进去的东西不再有人收。 */
  crash(): void {
    this.#output.end();
    this.#input.destroy();
    this.#finish({ ...EXITED, exitCode: 139, signal: 'SIGSEGV' });
  }
}

export class InProcessWorkerLauncher implements SandboxLauncher {
  readonly launches: LaunchRequest[] = [];
  readonly workers: InProcessWorker[] = [];
  /** 有就让 launch 以它拒绝（沙箱建不起来）。 */
  failWith: Error | undefined;
  /** 为真时新起的工作进程只收请求、不回。 */
  mute = false;

  probe(): Promise<SandboxSupport> {
    return Promise.resolve(FAKE_SANDBOX_SUPPORT);
  }

  launch(request: LaunchRequest): Promise<SandboxedProcess> {
    this.launches.push(request);
    if (this.failWith !== undefined) return Promise.reject(this.failWith);
    const backupDir = request.args[request.args.length - 1];
    if (backupDir === undefined) return Promise.reject(new TypeError('没有备份目录参数'));
    const worker = new InProcessWorker(request.runId, backupDir, this.mute);
    this.workers.push(worker);
    return Promise.resolve(worker);
  }
}
