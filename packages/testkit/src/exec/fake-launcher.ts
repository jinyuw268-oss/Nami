// FakeSandboxLauncher（06 第 4.5 节的 SandboxLauncher 的替身）：不起真进程、不起真沙箱（真的 Swift 包装程序是 F2 线做的，接上是 P1-20）。
// 每次 launch 按脚本给输出、退出码、拦截记录，记下收到的 LaunchRequest；脚本里的 action 可以在退出前做点事（例如往工作文件夹里写文件，
// 让“命令改了文件”这类测试看得到变化）。holdOpen 的进程像后台进程那样一直跑，直到 finish() 或 stop()。
// 和真包装程序一样：sandbox 为 enforce 时必须带 policy，为 none 时不许带，否则拒绝启动（启动失败，不退回不加规则运行）。
import type { DenialRecord, LaunchRequest, RunExit, RunResult, SandboxedProcess, SandboxLauncher, SandboxSetupError, SandboxSupport } from '@product/contracts';
import type { RunId } from '@product/protocol';

export interface FakeProcessScript {
  /** 退出前按序送出的输出。 */
  output?: { stream: 'stdout' | 'stderr'; text: string }[];
  /** 默认 0。 */
  exitCode?: number | null;
  signal?: string | null;
  /** 不自己退出，等 finish() 或 stop()。 */
  holdOpen?: boolean;
  denials?: DenialRecord[];
  leftovers?: { pid: number; command: string }[];
  reaped?: number;
  /** 送完输出、退出之前做的事。 */
  action?: (request: LaunchRequest) => void | Promise<void>;
  /** 有就拒绝启动（包装进程的 setupError）。 */
  setupError?: string;
  /** 有就让 exited 给出 setup_failed 并带这条消息：真启动器只有进程退出后才知道启动失败（结果文件里的 setupError），launch 早已返回。exited 永不拒绝。 */
  exitedError?: string;
}

export interface FakeLauncherOptions {
  script?: (request: LaunchRequest) => FakeProcessScript;
  support?: SandboxSupport;
  /** 算 durationMs 用，测试里传 FakeClock 的 now；不传就恒为 0（不碰真实时钟，CR-08）。 */
  now?: () => number;
}

export const FAKE_SANDBOX_SUPPORT: SandboxSupport = {
  mechanism: 'fake/launcher', netModes: ['none', 'proxy'], proxyOnlyLoopback: true, loopbackDenyPorts: true, unixSocketAllow: true,
  writeDeny: true, readAllowList: false, execRestriction: true, detection: ['os_error', 'os_log', 'inferred'], limits: ['wall'],
};

/** 一条能写入、能结束的字节流。 */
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
  /** stop 被调用的次数（宽限不能按次给，在启动请求的 graceMs 里）。 */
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
  /** exited 是否给出了 setup_failed（脚本里有 exitedError）。 */
  get failed(): boolean { return this.#failed; }
  get finished(): boolean { return this.#done; }

  /** 往标准输出或标准错误送一段文字（后台进程的测试用）。 */
  emit(stream: 'stdout' | 'stderr', text: string): void {
    (stream === 'stdout' ? this.stdout : this.stderr).push(new TextEncoder().encode(text));
  }

  /** 让进程自己退出；已经结束的忽略。 */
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

  /** 按脚本跑完：送输出、做 action、不 holdOpen 就退出。 */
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
    // 启动之后再让它跑：调用方先拿到 SandboxedProcess、挂上读取，输出才到
    setImmediate(() => { void process.play(); });
    return Promise.resolve(process);
  }
}
