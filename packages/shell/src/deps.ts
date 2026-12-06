// 外壳的可注入依赖。CR-08：packages/ 里时间、等待、随机数只能经注入；真实的实现在入口文件里（启动时装配），
// 测试给假的。ServiceLauncher 是“启动本机服务进程”这一步的接缝：外壳其余的代码不碰 child_process。
export type TimerId = number;

export interface Clock { now(): number }
export interface Timers {
  set(fn: () => void, ms: number): TimerId;
  clear(id: TimerId): void;
}
/** 密码学随机数（启动口令用）；不是可重放的伪随机。 */
export interface SecureRandom { bytes(count: number): Uint8Array }

export interface LaunchSpec {
  program: string;
  args: readonly string[];
  env: Readonly<Record<string, string>>;
}
export interface ExitInfo { code: number | null; signal: string | null }

/** 子进程的三条管道和退出事件交给外壳的这几个回调；标准输入由 ServiceProcess.writeLine 写。 */
export interface ProcessHandlers {
  onStdout(text: string): void;
  onStderr(text: string): void;
  onExit(info: ExitInfo): void;
  /** 起不来（找不到程序、没有权限）：message 只写原因，不含参数。 */
  onError(message: string): void;
}
export interface ServiceProcess {
  readonly pid: number | undefined;
  /** 向标准输入写一行（实现加换行）；标准输入已关闭返回 false。 */
  writeLine(line: string): boolean;
  kill(signal: 'SIGTERM' | 'SIGKILL'): void;
}
export interface ServiceLauncher { launch(spec: LaunchSpec, handlers: ProcessHandlers): ServiceProcess }

/** 外壳日志：调用方保证不把口令、登录地址、`ready` 整行交给它（11 第 9.6 节）；实现另做一道脱敏。 */
export interface ShellLog {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}
