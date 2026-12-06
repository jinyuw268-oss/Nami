// Guardianship: Start the service, restart it by retreating when the exit is unexpected, stop when writing fails, and start when the exit is normal stop (00 Section 3.3, step 5; 08 Section 9.5)
// Every time you restart it, it's a new process, new password, new port. Window, the dialogue box is not here: Supervisor Just process, status and text.SupervisorEvents Give it to me.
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
 * Re-starting rhythm.00 Section 3.3 reads "Pressing the distance" without a value, and is provisional as follows:
 * Interval: 1, 2, 4, 8, 16, 30 seconds to top; one run through stableMs Even if it is stable, the successive failures are zero;
 * Continuous maxConsecutiveFailures Once again, you stop and wait for the user point to "react" before you can rise and fail indefinitely.
 */
export interface RestartPolicy { backoffMs: readonly number[]; stableMs: number; maxConsecutiveFailures: number }
export const DEFAULT_RESTART_POLICY: RestartPolicy = Object.freeze({ backoffMs: [1000, 2000, 4000, 8000, 16000, 30000], stableMs: 60_000, maxConsecutiveFailures: 5 });

/** Operation on "Current run"; after operation send Back false, mintLoginCode Reject.*/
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
  /** Each start is now available (environment may change).*/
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

  /** First start; already running, nothing until we restart.*/
  start(): void {
    if (this.#state.kind === 'idle' || this.#state.kind === 'stopped') this.#launch();
  }

  /** User point "Relaunch": Write down failed or repeatedly failed and stop or try to re-start manually. Failure is zero.*/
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

  /** Normal exit: stop Wait for grace period; the process was gone by the time of return.*/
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
    // Only the "current run" event goes to diplomacy; what was written before the last run is gone.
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
