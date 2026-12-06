// This machine service is written to the starter ' s handshake line (Section 9.1, 9.2, 9.4, 9.5): starting, ready, failed, stopping, components.
// Just "Whether or not to write, write, write": the error in sequence is a procedural flaw, and it's thrown out.CR-06 Let the shell guess without writing a line.
import {
  STARTING_PHASES,
  type ComponentsReport, type FailedCode, type PipeStopReason, type RunMode, type ServiceToShell, type StartingPhase,
} from '@product/protocol';

export interface StartupOptions {
  mode: RunMode;
  /** Write a pipe message.*/
  send(message: ServiceToShell): void;
  /** Text for people sitting in front of the terminal.*/
  notice(text: string): void;
}

export interface ReadyInfo {
  apiVersion: number;
  port: number;
  pid: number;
  startedAt: number;
  /** Service the first login that you create when running alone; desktop mode is not given (the password is passed by the shell)boot Give it to me.*/
  firstLoginCode?: string;
}

/** The login address that the window and terminal will open (Section 9.1, step 4, Section 9.4).*/
export function loginUrl(port: number, code: string): string {
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new RangeError(`端口要是 1 到 65535 的整数，实际是 ${port}`);
  return `http://127.0.0.1:${port}/#login=${code}`;
}

export class StartupWriter {
  readonly #opts: StartupOptions;
  #phase = -1;
  #port: number | undefined;

  constructor(opts: StartupOptions) {
    this.#opts = opts;
  }

  /** ready port after writing; previously undefined. */
  get port(): number | undefined {
    return this.#port;
  }

  starting(phase: StartingPhase): void {
    if (this.#port !== undefined) throw new Error('ready 之后不能再写 starting');
    const index = STARTING_PHASES.indexOf(phase);
    if (index <= this.#phase) throw new Error(`starting 的先后要按 ${STARTING_PHASES.join('、')}，不能倒退或重复：${phase}`);
    this.#phase = index;
    this.#opts.send({ type: 'starting', phase });
  }

  /** Returns login address when running separately (also printed to terminal), desktop mode returns undefined. */
  ready(info: ReadyInfo): string | undefined {
    if (this.#port !== undefined) throw new Error('ready 只写一次');
    const { firstLoginCode, ...rest } = info;
    if (this.#opts.mode === 'desktop') {
      if (firstLoginCode !== undefined) throw new Error('桌面模式的第一个登录码来自外壳的 boot，ready 不带登录地址');
      this.#opts.send({ type: 'ready', v: 1, ...rest, mode: 'desktop' });
      this.#port = info.port;
      return undefined;
    }
    if (firstLoginCode === undefined) throw new Error('单独运行的 ready 要带第一个登录码（08 第 9.4 节）');
    const url = loginUrl(info.port, firstLoginCode);
    this.#opts.send({ type: 'ready', v: 1, ...rest, mode: 'standalone', loginUrl: url });
    this.#opts.notice(`登录地址：${url}`);
    this.#port = info.port;
    return url;
  }

  /** ready Then it's sent again, and then it's changed.*/
  components(report: ComponentsReport): void {
    if (this.#port === undefined) throw new Error('components 要在 ready 之后发（08 第 9.1 节第 3 步）');
    this.#opts.send({ type: 'components', report });
  }

  failed(code: FailedCode, message: string): void {
    this.#opts.send({ type: 'failed', code, message });
  }

  stopping(reason: PipeStopReason): void {
    this.#opts.send({ type: 'stopping', reason });
  }
}
