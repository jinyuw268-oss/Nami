// 监护：启动本机服务、意外退出时按退避重启、写入失败时停下、正常退出时发 stop（00 第 3.3 节第 5 步；08 第 9.5 节）。
// 每次重启都是新进程、新口令、新端口。窗口、对话框不在这里：Supervisor 只管进程，状态和消息经 SupervisorEvents 交出去。
import type { ComponentsReport, OwnerConfirmRequest, PipeStopReason, ShellToService } from '@product/protocol';
import type { Clock, ShellLog, TimerId, Timers, ServiceLauncher, LaunchSpec, SecureRandom } from './deps.js';
import { describeExitCode } from './exit-codes.js';
import { makeBootSecret } from './launch.js';
import { ServiceRun, type LoginCodeGrant, type PickFolderRequest, type ReadyInfo, type RunEnd } from './service-run.js';

export type ShellState =
  | { kind: 'idle' }
  | { kind: 'starting'; attempt: number }
  | { kind: 'running'; port: number; pid: number }
  | { kind: 'restarting'; attempt: number; delayMs: number; reason: string }
  | { kind: 'write_failed' }
  | { kind: 'halted'; detail: string }
  | { kind: 'stopping' }
  | { kind: 'stopped' };

/**
 * 重启的节奏。00 第 3.3 节只写“按退避间隔”，没有数值，下面是暂定：
 * 间隔 1、2、4、8、16、30 秒封顶；一次运行撑过 stableMs 就算稳定，连续失败的计数清零；
 * 连续 maxConsecutiveFailures 次起不来或很快又退出，就停下来等用户点“重新启动”，免得无限地起、无限地失败。
 */
export interface RestartPolicy { backoffMs: readonly number[]; stableMs: number; maxConsecutiveFailures: number }
export const DEFAULT_RESTART_POLICY: RestartPolicy = Object.freeze({ backoffMs: [1000, 2000, 4000, 8000, 16000, 30000], stableMs: 60_000, maxConsecutiveFailures: 5 });

/** 对“当前这一次运行”的操作；运行结束后 send 返回 false、mintLoginCode 拒绝。 */
export interface ServiceHandle {
  send(message: ShellToService): boolean;
  mintLoginCode(holder?: 'window' | 'shell', ttlSec?: number): Promise<LoginCodeGrant>;
}
export interface SupervisorEvents {
  onState(state: ShellState): void;
  onReady(info: ReadyInfo, service: ServiceHandle): void;
  onOwnerConfirm(request: OwnerConfirmRequest, service: ServiceHandle): void;
  onPickFolder(request: PickFolderRequest, service: ServiceHandle): void;
  onComponents(report: ComponentsReport): void;
}
export interface SupervisorDeps {
  clock: Clock;
  timers: Timers;
  launcher: ServiceLauncher;
  random: SecureRandom;
  log: ShellLog;
  /** 每次启动现取（环境可能变）。 */
  launchSpec(): LaunchSpec;
  events: SupervisorEvents;
  policy?: RestartPolicy;
}

export class Supervisor {
  #deps: SupervisorDeps;
  #policy: RestartPolicy;
  #state: ShellState = { kind: 'idle' };
  #current: ServiceRun | undefined;
  #timer: TimerId | undefined;
  #failures = 0;
  #attempt = 0;
  #stopping: Promise<void> | undefined;

  constructor(deps: SupervisorDeps) {
    this.#deps = deps;
    this.#policy = deps.policy ?? DEFAULT_RESTART_POLICY;
  }

  get state(): ShellState { return this.#state; }

  /** 第一次启动；已经在跑、在等重启时什么也不做。 */
  start(): void {
    if (this.#state.kind === 'idle' || this.#state.kind === 'stopped') this.#launch();
  }

  /** 用户点“重新启动”：写入失败或反复失败停下之后，或想手动重来。失败计数清零。 */
  async restart(): Promise<void> {
    if (this.#stopping !== undefined) return;
    this.#clearTimer();
    const current = this.#current;
    if (current !== undefined) {
      this.#current = undefined;
      await current.stop('shell');
    }
    this.#failures = 0;
    this.#launch();
  }

  /** 正常退出：发 stop，等宽限期；返回时进程已经没了。 */
  stop(reason: PipeStopReason): Promise<void> {
    this.#stopping ??= this.#stop(reason);
    return this.#stopping;
  }

  async #stop(reason: PipeStopReason): Promise<void> {
    this.#clearTimer();
    this.#setState({ kind: 'stopping' });
    const current = this.#current;
    this.#current = undefined;
    if (current !== undefined) await current.stop(reason);
    this.#setState({ kind: 'stopped' });
  }

  #setState(state: ShellState): void {
    this.#state = state;
    this.#deps.events.onState(state);
  }

  #clearTimer(): void {
    if (this.#timer !== undefined) this.#deps.timers.clear(this.#timer);
    this.#timer = undefined;
  }

  #launch(): void {
    this.#attempt += 1;
    this.#setState({ kind: 'starting', attempt: this.#attempt });
    const { events } = this.#deps;
    // 只有“当前这一次运行”的事件才往外交；上一次运行结束前还在写的东西不再理会。
    const current = (): boolean => this.#current === run;
    const run: ServiceRun = new ServiceRun(
      { clock: this.#deps.clock, timers: this.#deps.timers, launcher: this.#deps.launcher, log: this.#deps.log },
      this.#deps.launchSpec(),
      makeBootSecret(this.#deps.random),
      {
        onReady: (info) => {
          if (!current()) return;
          this.#setState({ kind: 'running', port: info.port, pid: info.pid });
          events.onReady(info, run);
        },
        onOwnerConfirm: (request) => {
          if (current()) events.onOwnerConfirm(request, run);
        },
        onPickFolder: (request) => {
          if (current()) events.onPickFolder(request, run);
        },
        onComponents: (report) => {
          if (current()) events.onComponents(report);
        },
        onFailed: () => undefined,
        onEnd: (end) => this.#onEnded(run, end),
      },
    );
    this.#current = run;
    run.start();
  }

  #onEnded(run: ServiceRun, end: RunEnd): void {
    if (this.#current !== run) return;
    this.#current = undefined;
    if (end.stopRequested) return;
    if (end.writeFailed) {
      this.#deps.log.error('本机服务因无法写入执行记录而停止，外壳不自动重启，等用户点“重新启动”（08 第 9.5 节 D-13）');
      this.#setState({ kind: 'write_failed' });
      return;
    }
    const stable = end.reachedReady && end.endedAt - end.startedAt >= this.#policy.stableMs;
    if (stable) this.#failures = 0;
    const reason = describeEnd(end);
    const delayIndex = Math.min(this.#failures, this.#policy.backoffMs.length - 1);
    const delayMs = this.#policy.backoffMs[delayIndex] ?? 1000;
    this.#failures += 1;
    if (this.#failures >= this.#policy.maxConsecutiveFailures) {
      this.#deps.log.error(`本机服务连续 ${this.#failures} 次起不来或很快退出，不再自动重启：${reason}`);
      this.#setState({ kind: 'halted', detail: reason });
      return;
    }
    this.#deps.log.warn(`本机服务意外退出（${reason}），${delayMs} 毫秒后重启`);
    this.#setState({ kind: 'restarting', attempt: this.#attempt + 1, delayMs, reason });
    this.#timer = this.#deps.timers.set(() => {
      this.#timer = undefined;
      this.#launch();
    }, delayMs);
  }
}

function describeEnd(end: RunEnd): string {
  if (end.spawnError !== undefined) return `起不来：${end.spawnError}`;
  if (end.stalled) return '启动时卡死';
  if (end.failedCode !== undefined) return `启动失败：${end.failedCode}`;
  if (end.exitCode === null) return `被信号结束（${end.signal ?? 'null'}）`;
  return describeExitCode(end.exitCode);
}
