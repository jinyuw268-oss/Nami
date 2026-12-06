// 本机服务的一次运行：启动、握手、收发管道消息、停止（08 第 9.1、9.2、9.5 节）。
// 一个 ServiceRun 对应一个进程；进程没了它就结束，重启由 Supervisor 新建一个（新口令、新端口）。
// 日志规矩（11 第 9.6 节，SR-43）：不记启动口令、登录码、窗口地址，也不整行记 `ready`，只记端口和进程号。
import {
  BOOT_LOGIN_CODE_TTL_SEC, encodePipeLine, HELPER_UNSUPPORTED_ERROR, parseServiceToShellLine, STARTING_STALL_MS, STOP_DEFAULT_GRACE_MS,
  type ComponentsReport, type FailedCode, type LoginCodeHolder, type OwnerConfirmRequest, type PipeStopReason, type ShellToService,
} from '@product/protocol';
import type { Clock, ExitInfo, LaunchSpec, ServiceLauncher, ServiceProcess, ShellLog, TimerId, Timers } from './deps.js';
import { bootLine } from './launch.js';
import { LineReader } from './line-reader.js';
import { isWriteFailure } from './write-failure.js';

/** 等 `login_code` 回来的时限。08 没写，暂定 10 秒（服务只要在内存里铸一个码）。 */
export const MINT_REPLY_TIMEOUT_MS = 10_000;
const STDERR_LOG_LINES = 200;
const STDERR_TAIL_LINES = 20;

export interface RunDeps { clock: Clock; timers: Timers; launcher: ServiceLauncher; log: ShellLog }

export interface ReadyInfo {
  port: number;
  pid: number;
  apiVersion: number;
  readyAt: number;
  /** 启动口令，自 `ready` 起 120 秒内一次有效（08 第 9.1 节第 4 步）；窗口用过一次就作废。 */
  bootSecret: string;
  bootSecretValidUntil: number;
}
export interface PickFolderRequest { id: number; purpose: string; multiple: boolean }
export interface RunEvents {
  onReady(info: ReadyInfo): void;
  onOwnerConfirm(request: OwnerConfirmRequest): void;
  onPickFolder(request: PickFolderRequest): void;
  onComponents(report: ComponentsReport): void;
  onFailed(code: FailedCode, message: string): void;
  /** 进程没了（同步调用，早于 ended 这个 Promise 兑现）。 */
  onEnd(end: RunEnd): void;
}
export interface LoginCodeGrant { code: string; expiresAt: number }

export interface RunEnd {
  startedAt: number;
  endedAt: number;
  reachedReady: boolean;
  exitCode: number | null;
  signal: string | null;
  failedCode: FailedCode | undefined;
  /** 退出码 74，或收到过 `failed` 且码是 journal_write_failed：外壳不自动重启（D-13）。 */
  writeFailed: boolean;
  stopRequested: boolean;
  /** `starting` 之间超过 30 秒没有新行，外壳结束了进程。 */
  stalled: boolean;
  /** 起不来（找不到程序、没有权限）时的原因。 */
  spawnError: string | undefined;
  /** 标准错误的最后几行（已交给日志脱敏前的原文，只在内存里，不落盘、不进窗口）。 */
  stderrTail: string[];
}

interface PendingMint {
  resolve(grant: LoginCodeGrant): void;
  reject(error: Error): void;
  timer: TimerId;
}

export class ServiceRun {
  readonly ended: Promise<RunEnd>;
  #deps: RunDeps;
  #events: RunEvents;
  #spec: LaunchSpec;
  #bootSecret: string;
  #process: ServiceProcess | undefined;
  #stdout = new LineReader();
  #stderr = new LineReader();
  #stderrLogged = 0;
  #stderrTail: string[] = [];
  #startedAt = 0;
  #ready = false;
  #done = false;
  #stalled = false;
  #stopRequested = false;
  #failedCode: FailedCode | undefined;
  #spawnError: string | undefined;
  #stallTimer: TimerId | undefined;
  #graceTimer: TimerId | undefined;
  #nextMintId = 1;
  #pending = new Map<number, PendingMint>();
  #finish: (end: RunEnd) => void = () => undefined;

  constructor(deps: RunDeps, spec: LaunchSpec, bootSecret: string, events: RunEvents) {
    this.#deps = deps;
    this.#spec = spec;
    this.#bootSecret = bootSecret;
    this.#events = events;
    this.ended = new Promise<RunEnd>((resolve) => {
      this.#finish = resolve;
    });
  }

  get isReady(): boolean { return this.#ready; }
  get isDone(): boolean { return this.#done; }

  /** 启动进程，第一件事是把 boot 写进标准输入；然后开始数“30 秒没有新行”。 */
  start(): void {
    this.#startedAt = this.#deps.clock.now();
    this.#process = this.#deps.launcher.launch(this.#spec, {
      onStdout: (text) => this.#onStdout(text),
      onStderr: (text) => this.#onStderr(text),
      onExit: (info) => this.#end(info),
      onError: (message) => {
        this.#spawnError = message;
        this.#deps.log.error(`本机服务起不来：${message}`);
        this.#end({ code: null, signal: null });
      },
    });
    this.#process.writeLine(bootLine(this.#bootSecret));
    this.#armStall();
  }

  send(message: ShellToService): boolean {
    return this.#process?.writeLine(encodePipeLine(message).slice(0, -1)) ?? false;
  }

  /** 向服务要一个新的登录码（窗口用，或 holder 'shell' 给外壳自己调接口用）。 */
  mintLoginCode(holder: LoginCodeHolder = 'window', ttlSec?: number): Promise<LoginCodeGrant> {
    if (this.#done || !this.#ready) return Promise.reject(new Error('本机服务不在运行'));
    const id = this.#nextMintId;
    this.#nextMintId += 1;
    return new Promise<LoginCodeGrant>((resolve, reject) => {
      const timer = this.#deps.timers.set(() => {
        this.#pending.delete(id);
        reject(new Error('本机服务没有回登录码'));
      }, MINT_REPLY_TIMEOUT_MS);
      this.#pending.set(id, { resolve, reject, timer });
      const sent = this.send(ttlSec === undefined ? { type: 'mint_login_code', id, holder } : { type: 'mint_login_code', id, holder, ttlSec });
      if (!sent) {
        this.#deps.timers.clear(timer);
        this.#pending.delete(id);
        reject(new Error('写不进本机服务的标准输入'));
      }
    });
  }

  /** 发 `stop`，宽限期（默认 10 秒，08 第 9.5 节）一到还没退出就强制结束。 */
  stop(reason: PipeStopReason, graceMs: number = STOP_DEFAULT_GRACE_MS): Promise<RunEnd> {
    if (this.#done) return this.ended;
    this.#stopRequested = true;
    this.send({ type: 'stop', reason, graceMs });
    if (this.#graceTimer === undefined) {
      this.#graceTimer = this.#deps.timers.set(() => {
        this.#graceTimer = undefined;
        this.#deps.log.warn(`宽限期 ${graceMs} 毫秒已到，本机服务还没退出，强制结束`);
        this.#process?.kill('SIGKILL');
      }, graceMs);
    }
    return this.ended;
  }

  kill(): void {
    this.#process?.kill('SIGKILL');
  }

  #armStall(): void {
    this.#clearStall();
    if (this.#ready || this.#done) return;
    this.#stallTimer = this.#deps.timers.set(() => {
      this.#stallTimer = undefined;
      this.#stalled = true;
      this.#deps.log.error(`启动时 ${STARTING_STALL_MS / 1000} 秒内没有任何新的一行，判定卡死，结束进程`);
      this.#process?.kill('SIGKILL');
    }, STARTING_STALL_MS);
  }

  #clearStall(): void {
    if (this.#stallTimer !== undefined) this.#deps.timers.clear(this.#stallTimer);
    this.#stallTimer = undefined;
  }

  #onStdout(text: string): void {
    const batch = this.#stdout.push(text);
    if (batch.dropped > 0) this.#deps.log.warn(`管道上有 ${batch.dropped} 行超长，已丢掉`);
    for (const line of batch.lines) {
      this.#armStall();
      this.#handle(line);
    }
  }

  #onStderr(text: string): void {
    for (const line of this.#stderr.push(text).lines) {
      this.#stderrTail.push(line);
      if (this.#stderrTail.length > STDERR_TAIL_LINES) this.#stderrTail.shift();
      if (this.#stderrLogged < STDERR_LOG_LINES) {
        this.#stderrLogged += 1;
        this.#deps.log.info(`service: ${line}`);
      }
    }
  }

  #handle(line: string): void {
    const parsed = parseServiceToShellLine(line);
    if (!parsed.ok) {
      // 不复述内容：ready、login_code 一类的行里有口令。
      this.#deps.log.warn(`管道上有一行不合格的消息，已忽略（${parsed.issues.length} 个问题）`);
      return;
    }
    const message = parsed.value;
    switch (message.type) {
      case 'starting':
        this.#deps.log.info(`启动阶段：${message.phase}`);
        return;
      case 'ready':
        this.#onReady(message.port, message.pid, message.apiVersion, message.mode);
        return;
      case 'login_code':
        this.#onLoginCode(message.id, message.code, message.expiresAt);
        return;
      case 'failed':
        this.#failedCode = message.code;
        this.#deps.log.error(`本机服务报告失败：${message.code}：${message.message}`);
        this.#events.onFailed(message.code, message.message);
        return;
      case 'stopping':
        this.#deps.log.info(`本机服务在停：${message.reason}`);
        return;
      case 'owner_confirm':
        this.#events.onOwnerConfirm(message);
        return;
      case 'components':
        this.#events.onComponents(message.report);
        return;
      case 'pick_folder':
        this.#events.onPickFolder({ id: message.id, purpose: message.purpose, multiple: message.multiple });
        return;
      case 'start_helper':
        // 辅助程序的启动等 X0-02（安排 A）：现在回“不支持”，免得服务一直等。
        this.#deps.log.warn('本机服务要求启动辅助程序，外壳还不支持，回绝');
        this.send({ type: 'helper_started', id: message.id, ok: false, error: HELPER_UNSUPPORTED_ERROR });
    }
  }

  #onReady(port: number, pid: number, apiVersion: number, mode: 'desktop' | 'standalone'): void {
    if (this.#ready) return;
    if (mode !== 'desktop') {
      this.#deps.log.error('桌面启动的本机服务报了 standalone 模式，结束进程');
      this.#process?.kill('SIGKILL');
      return;
    }
    this.#ready = true;
    this.#clearStall();
    const readyAt = this.#deps.clock.now();
    this.#deps.log.info(`本机服务就绪：port=${port} pid=${pid}`);
    this.#events.onReady({ port, pid, apiVersion, readyAt, bootSecret: this.#bootSecret, bootSecretValidUntil: readyAt + BOOT_LOGIN_CODE_TTL_SEC * 1000 });
  }

  #onLoginCode(id: number, code: string, expiresAt: number): void {
    const pending = this.#pending.get(id);
    if (pending === undefined) {
      this.#deps.log.warn('收到没人要的登录码回复，已忽略');
      return;
    }
    this.#pending.delete(id);
    this.#deps.timers.clear(pending.timer);
    pending.resolve({ code, expiresAt });
  }

  #end(info: ExitInfo): void {
    if (this.#done) return;
    this.#done = true;
    this.#clearStall();
    if (this.#graceTimer !== undefined) this.#deps.timers.clear(this.#graceTimer);
    for (const pending of this.#pending.values()) {
      this.#deps.timers.clear(pending.timer);
      pending.reject(new Error('本机服务已退出'));
    }
    this.#pending.clear();
    this.#deps.log.info(`本机服务退出：code=${info.code ?? 'null'} signal=${info.signal ?? 'null'}`);
    const end: RunEnd = {
      startedAt: this.#startedAt,
      endedAt: this.#deps.clock.now(),
      reachedReady: this.#ready,
      exitCode: info.code,
      signal: info.signal,
      failedCode: this.#failedCode,
      writeFailed: isWriteFailure(info.code, this.#failedCode),
      stopRequested: this.#stopRequested,
      stalled: this.#stalled,
      spawnError: this.#spawnError,
      stderrTail: [...this.#stderrTail],
    };
    this.#events.onEnd(end);
    this.#finish(end);
  }
}
