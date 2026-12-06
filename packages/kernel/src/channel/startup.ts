// 本机服务写给启动者的握手行（08 第 9.1、9.2、9.4、9.5 节）：starting、ready、failed、stopping、components。
// 只管“该不该写、写什么”：先后顺序错了是程序缺陷，抛出（CR-06），不悄悄写一行错的让外壳去猜。
import {
  STARTING_PHASES,
  type ComponentsReport, type FailedCode, type PipeStopReason, type RunMode, type ServiceToShell, type StartingPhase,
} from '@product/protocol';

export interface StartupOptions {
  mode: RunMode;
  /** 写一条管道消息（标准输出）。 */
  send(message: ServiceToShell): void;
  /** 给坐在终端前的人看的文字（标准错误）。 */
  notice(text: string): void;
}

export interface ReadyInfo {
  apiVersion: number;
  port: number;
  pid: number;
  startedAt: number;
  /** 单独运行时服务自己铸造的第一个登录码；桌面模式不给（口令由外壳经 boot 交来）。 */
  firstLoginCode?: string;
}

/** 窗口和终端要打开的登录地址（08 第 9.1 节第 4 步、9.4 节）。 */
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

  /** ready 写出之后的端口；之前是 undefined。 */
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

  /** 返回单独运行时的登录地址（也已打印到终端），桌面模式返回 undefined。 */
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

  /** ready 之后发一次，装配变化时再发。 */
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
