// FakeSandboxLauncher (06 Section 4.5 SandboxLauncher The double: not having a real process, not a real sandbox.Swift The packaging program is...F2 It's wired. It's connected.P1-20).
// Every time launch- Get it out by script. Exit code. Intercept the records.LaunchRequest;in scripts action You can do something before you leave (e.g. write a file in a work folder, or you can do something about it).
// I'm gonna make it look like "order changes the file."holdOpen The process runs like the backstage process until finish () or stop ().
// Like the real packaging program: sandbox Yes enforce It's gotta be.policy..and none Do not take it, or refuse to start (start failed, do not return to unruled operation).
import type { DenialRecord, LaunchRequest, RunExit, RunResult, SandboxedProcess, SandboxLauncher, SandboxSetupError, SandboxSupport } from '@product/contracts';
import type { RunId } from '@product/protocol';

export interface FakeProcessScript {
  /** Output sent in order before exit.*/
  output?: { stream: 'stdout' | 'stderr'; text: string }[];
  /** Default.*/
  exitCode?: number | null;
  signal?: string | null;
  /** You don't quit. Wait.finish () or stop (). */
  holdOpen?: boolean;
  denials?: DenialRecord[];
  leftovers?: { pid: number; command: string }[];
  reaped?: number;
  /** Send out the output and quit what you did before.*/
  action?: (request: LaunchRequest) => void | Promise<void>;
  /** Refusal to start if available (packaging process)setupError). */
  setupError?: string;
  /** Let's go.exited Give setup_failed And take the message that the real starter only knows the failure to start when the process is out.setupError), launch Already back.exited Never say no.*/
  exitedError?: string;
}

export interface FakeLauncherOptions {
  script?: (request: LaunchRequest) => FakeProcessScript;
  support?: SandboxSupport;
  /** Fine.durationMs Yes, it's in the test.FakeClock It's...now; without passing it up to zero (without touching the real clock)CR-08). */
  now?: () => number;
}

export const FAKE_SANDBOX_SUPPORT: SandboxSupport = {
  mechanism: 'fake/launcher', netModes: ['none', 'proxy'], proxyOnlyLoopback: true, loopbackDenyPorts: true, unixSocketAllow: true,
  writeDeny: true, readAllowList: false, execRestriction: true, detection: ['os_error', 'os_log', 'inferred'], limits: ['wall'],
};

/** A bytestream that can be written, that can end.*/
class Pipe implements AsyncIterable<Uint8Array> {
  readonly #queue: Uint8Array[] = [];
  #ended = false;
  #wake: (() => void) | undefined;

  push(bytes: Uint8Array): void {
    if (this.#ended) return;
    this.#queue.push(bytes);
    this.#wake?.();
  }

  end(): void {
    this.#ended = true;
    this.#wake?.();
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<Uint8Array> {
    for (;;) {
      const next = this.#queue.shift();
      if (next !== undefined) { yield next; continue; }
      if (this.#ended) return;
      await new Promise<void>((resolve) => { this.#wake = resolve; });
      this.#wake = undefined;
    }
  }
}

export class FakeProcess implements SandboxedProcess {
  readonly runId: RunId;
  readonly stdout: Pipe = new Pipe();
  readonly stderr: Pipe = new Pipe();
  readonly exited: Promise<RunExit>;
  /** stop Number of calls (not granted in per cent, in start-up request)graceMs- It's in.*/
  stopCount = 0;
  readonly #script: FakeProcessScript;
  readonly #request: LaunchRequest;
  readonly #started: number;
  readonly #now: () => number;
  #settle: (result: RunExit) => void = () => undefined;
  #done = false;
  #failed = false;

  constructor(request: LaunchRequest, script: FakeProcessScript, now: () => number) {
    this.runId = request.runId;
    this.#request = request;
    this.#script = script;
    this.#now = now;
    this.#started = now();
    this.exited = new Promise<RunExit>((resolve) => { this.#settle = resolve; });
  }

  get request(): LaunchRequest { return this.#request; }
  /** exited Did you give it to me?setup_failed (Scripts are in it)exitedError). */
  get failed(): boolean { return this.#failed; }
  get finished(): boolean { return this.#done; }

  /** Sending a text (testing for back-office processes) to a standard output or standard error.*/
  emit(stream: 'stdout' | 'stderr', text: string): void {
    (stream === 'stdout' ? this.stdout : this.stderr).push(new TextEncoder().encode(text));
  }

  /** Get the process out of itself; end of neglect.*/
  finish(result: { exitCode?: number | null; signal?: string | null; killed?: RunResult['killed'] } = {}): void {
    if (this.#done) return;
    this.#done = true;
    this.stdout.end();
    this.stderr.end();
    if (this.#script.exitedError !== undefined) {
      this.#failed = true;
      const error: SandboxSetupError = Object.assign(new Error(this.#script.exitedError), { name: 'SandboxSetupError' as const, code: 'sandbox_failed' as const });
      this.#settle({ kind: 'setup_failed', error });
      return;
    }
    this.#settle({
      kind: 'exited',
      exitCode: result.exitCode === undefined ? (this.#script.exitCode === undefined ? 0 : this.#script.exitCode) : result.exitCode,
      signal: result.signal === undefined ? (this.#script.signal ?? null) : result.signal,
      durationMs: Math.max(0, this.#now() - this.#started),
      killed: result.killed ?? 'no',
      sandbox: this.#request.sandbox,
      denials: this.#script.denials ?? [],
      leftovers: this.#script.leftovers ?? [],
      reaped: this.#script.reaped ?? 0,
    });
  }

  async stop(): Promise<void> {
    this.stopCount += 1;
    this.finish({ exitCode: null, signal: 'SIGTERM', killed: 'graceful' });
    await this.exited;
  }

  /** Run by script: Send out, do it.action No, no.holdOpen Just quit.*/
  async play(): Promise<void> {
    for (const part of this.#script.output ?? []) this.emit(part.stream, part.text);
    await this.#script.action?.(this.#request);
    if (this.#script.holdOpen !== true) this.finish();
  }
}

export class FakeSandboxLauncher implements SandboxLauncher {
  readonly launches: LaunchRequest[] = [];
  readonly processes: FakeProcess[] = [];
  readonly #options: FakeLauncherOptions;

  constructor(options: FakeLauncherOptions = {}) {
    this.#options = options;
  }

  probe(): Promise<SandboxSupport> {
    return Promise.resolve(this.#options.support ?? FAKE_SANDBOX_SUPPORT);
  }

  launch(request: LaunchRequest): Promise<SandboxedProcess> {
    if (request.sandbox === 'enforce' && request.policy === undefined) return Promise.reject(new Error('sandbox 为 enforce 时必须带 policy'));
    if (request.sandbox === 'none' && request.policy !== undefined) return Promise.reject(new Error('sandbox 为 none 时不许带 policy'));
    this.launches.push(request);
    const script = this.#options.script?.(request) ?? {};
    if (script.setupError !== undefined) return Promise.reject(new Error(script.setupError));
    const process = new FakeProcess(request, script, this.#options.now ?? (() => 0));
    this.processes.push(process);
    // Let it run after it starts: Caller gets it first.SandboxedProcess, and read it, and the output is only here.
    setImmediate(() => { void process.play(); });
    return Promise.resolve(process);
  }
}
