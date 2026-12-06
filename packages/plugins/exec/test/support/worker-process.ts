// Processed doubles in the documentation process: runFileWorker Put it on two tubes.SandboxedProcess Here.FileWorkerSession / FileWorkerExecutor.
// No real process, no system sandbox: the session on the side of the service end is measured, restarted, backed up in the library; the real process real sandbox is in file-worker-real.test.ts.
import { createInterface } from 'node:readline';
import { PassThrough, Writable } from 'node:stream';
import type { LaunchRequest, RunExit, SandboxedProcess, SandboxLauncher, SandboxSupport } from '@product/contracts';
import type { RunId } from '@product/protocol';
import { FAKE_SANDBOX_SUPPORT } from '@product/testkit';
import { READY_LINE } from '../../src/file-worker/wire.js';
import { runFileWorker } from '../../src/file-worker/worker.js';

const EXITED: Extract<RunExit, { kind: 'exited' }> = { kind: 'exited', exitCode: 0, signal: null, durationMs: 0, killed: 'no', sandbox: 'enforce', denials: [], leftovers: [], reaped: 0 };

async function* silence(): AsyncGenerator<Uint8Array> {
  // No error output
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

  /** Number of requests received.*/
  received = 0;

  constructor(runId: RunId, backupDir: string, mute: boolean) {
    this.runId = runId;
    this.stdout = this.#output;
    this.stdin = Writable.toWeb(this.#input);
    this.exited = new Promise<RunExit>((resolve) => { this.#finish = resolve; });
    if (mute) {
      // Mute: Only ready, receive requests but not return until they are stopped or collapsed
      this.#output.write(`${READY_LINE}\n`);
      createInterface({ input: this.#input }).on('line', () => { this.received += 1; }).on('close', () => { this.#output.end(); this.#finish(EXITED); });
      return;
    }
    // It's different: cycle runs to the end of the input, then the output tube closes.exited Set; no mistakes in the loop should be made, let them be.exited We're gonna take the non-zero exit code and we're gonna get it.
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

  /** The simulation process went down: output broke, exit code was not zero, and the stuff that was written in was no longer collected.*/
  crash(): void {
    this.#output.end();
    this.#input.destroy();
    this.#finish({ ...EXITED, exitCode: 139, signal: 'SIGSEGV' });
  }
}

export class InProcessWorkerLauncher implements SandboxLauncher {
  readonly launches: LaunchRequest[] = [];
  readonly workers: InProcessWorker[] = [];
  /** Let's go.launch And it refused.*/
  failWith: Error | undefined;
  /** The new work process for real times is only requested and not returned.*/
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
