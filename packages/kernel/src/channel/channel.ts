// 内核的通道模块（02 第 8.2 节；08 第 9 节）：本机服务和启动者（外壳或终端）之间的唯一一条线。
// 桌面模式：标准输入是外壳发来的 JSON 行（第一行必须是 boot），标准输出是服务写给外壳的 JSON 行。
// 单独运行：标准输入是终端，只认 login、stop 两条命令和对本人确认的回答；握手行照样写在标准输出。
// 这里不碰 process 的标准输入输出：谁把它们接进来（write、notice、feed）由内核的入口决定，所以全部可以用假的输入输出测。
import type { Clock } from '@product/contracts';
import {
  MINT_LOGIN_CODE_DEFAULT_TTL_SEC, STANDALONE_LOGIN_CODE_TTL_SEC, STDIN_CLOSED_EXIT_MS, STOP_DEFAULT_GRACE_MS, encodePipeLine, parseShellToServiceLine,
  type LoginCodeHolder, type PipeStopReason, type RunMode, type SchemaIssue, type ServiceToShell, type ShellToService,
} from '@product/protocol';
import { BootGate, type BootOutcome } from './boot.js';
import { Dialogs, type ConfirmOutcome, type OwnerConfirmAsk, type PickFolderOptions, type PickOutcome } from './dialogs.js';
import { HelperRequests, type HelperOutcome } from './helper.js';
import { LineSplitter, type LineItem } from './lines.js';
import { StartupWriter, loginUrl } from './startup.js';

export type ChannelProblem =
  | { kind: 'line_too_long' }
  | { kind: 'invalid_line'; issues: readonly SchemaIssue[] }                       // 只有路径和说明，不含值（可能是口令）
  | { kind: 'unexpected_message'; messageType: ShellToService['type'] }
  // late：这个 id 发出过请求、已经结束（到期、取消、已回过）——外壳迟到或重复的回话，忽略就是，不是协议错误。
  // 没有 late 的是从没发过的 id。问题里不写路径、登录码、口令。
  | { kind: 'unknown_id'; messageType: 'owner_confirm_result' | 'folder_picked' | 'helper_started'; late?: true }
  | { kind: 'unknown_command' }
  | { kind: 'handler_failed'; messageType: 'mint_login_code'; error: unknown };

export interface ChannelHandlers {
  /** 铸造登录码。管道上的 ttlSec 是秒，AuthService 用毫秒：换算只在通道这一处做（08 第 9.2 节）。 */
  mintLoginCode(request: { holder: LoginCodeHolder; ttlMs: number }): Promise<{ code: string; expiresAt: number }>;
  /** 请求优雅停止；通道只会调一次。 */
  stop(request: { reason: PipeStopReason; graceMs: number }): void;
  /** 收到不该收到或读不懂的内容；不含原文。 */
  problem(problem: ChannelProblem): void;
}

export interface ChannelOptions {
  mode: RunMode;
  clock: Clock;
  /** 写标准输出（每条消息一行，已带换行）。 */
  write(text: string): void;
  /** 写给终端前的人看的文字（标准错误）。 */
  notice(text: string): void;
  /** 标准输入连着终端吗；只对单独运行有意义（08 第 9.4 节）。 */
  hasTerminal: boolean;
  handlers: ChannelHandlers;
  maxLineChars?: number;
}

export class Channel {
  /** 握手行：starting、ready、failed、stopping、components。 */
  readonly startup: StartupWriter;
  readonly #opts: ChannelOptions;
  readonly #splitter: LineSplitter;
  readonly #dialogs: Dialogs;
  readonly #helpers: HelperRequests;
  readonly #gate: BootGate | undefined;
  readonly #bootOutcome: Promise<BootOutcome> | undefined;
  #stopRequested = false;

  constructor(opts: ChannelOptions) {
    this.#opts = opts;
    this.#splitter = new LineSplitter(opts.maxLineChars);
    const send = (message: ServiceToShell): void => opts.write(encodePipeLine(message));
    this.startup = new StartupWriter({ mode: opts.mode, send, notice: opts.notice });
    this.#dialogs = new Dialogs({ mode: opts.mode, clock: opts.clock, send, notice: opts.notice, hasTerminal: opts.hasTerminal });
    this.#helpers = new HelperRequests({ mode: opts.mode, send });
    if (opts.mode === 'desktop') {
      this.#gate = new BootGate(opts.clock);
      this.#bootOutcome = this.#gate.wait();
    }
  }

  /** 桌面模式：启动口令关口的结果（从创建通道起计 5 秒）。 */
  awaitBoot(): Promise<BootOutcome> {
    if (this.#bootOutcome === undefined) throw new Error('只有桌面模式有启动口令关口');
    return this.#bootOutcome;
  }

  ownerConfirm(ask: OwnerConfirmAsk): Promise<ConfirmOutcome> {
    return this.#dialogs.ownerConfirm(ask);
  }

  /** 路线 A′：请外壳启动辅助程序（08 第 9.2 节）。授权实验有结论之前外壳回 unsupported；单独运行、输入已关闭回 unavailable。 */
  startHelper(port: number, secret: string): Promise<HelperOutcome> {
    return this.#helpers.start(port, secret);
  }

  /** 选文件夹：到时限（PICK_FOLDER_HOLD_MS）、信号取消、已经挂着一个都回 cancelled；单独运行、输入已关闭回 unavailable。 */
  pickFolder(purpose: string, multiple: boolean, options?: PickFolderOptions): Promise<PickOutcome> {
    return this.#dialogs.pickFolder(purpose, multiple, options);
  }

  /** 标准输入来了一块文本。 */
  feed(chunk: string): void {
    for (const item of this.#splitter.push(chunk)) this.#handle(item);
  }

  /** 标准输入关了。桌面模式 5 秒后按 shell 请求停止（08 第 9.3 节）；单独运行不停（Ctrl-D 不该杀掉服务）。 */
  inputClosed(): void {
    for (const item of this.#splitter.end()) this.#handle(item);
    this.#dialogs.inputClosed();
    this.#helpers.inputClosed();
    const gate = this.#gate;
    if (gate === undefined) return;
    if (gate.result === undefined) return gate.inputClosed();
    if (!gate.result.ok) return;
    const abort = new AbortController();
    // void：结果就是调用处理方的 stop；sleep 只在这里创建，不会被 abort，拒绝了是缺陷，让它成为未处理的拒绝。
    void this.#opts.clock.sleep(STDIN_CLOSED_EXIT_MS, abort.signal).then(() => this.#requestStop('shell', STOP_DEFAULT_GRACE_MS));
  }

  #handle(item: LineItem): void {
    const gate = this.#gate;
    if (gate !== undefined && gate.result === undefined) {
      if (item.kind === 'line') gate.firstLine(item.text);
      else gate.unreadable();
      return;
    }
    if (gate?.result?.ok === false) return;
    if (this.#opts.mode === 'standalone' && !this.#opts.hasTerminal) return;
    if (item.kind === 'too_long') return this.#opts.handlers.problem({ kind: 'line_too_long' });
    if (this.#opts.mode === 'standalone') return this.#terminalLine(item.text);
    const parsed = parseShellToServiceLine(item.text);
    if (!parsed.ok) return this.#opts.handlers.problem({ kind: 'invalid_line', issues: parsed.issues });
    this.#route(parsed.value);
  }

  #route(message: ShellToService): void {
    const { handlers } = this.#opts;
    switch (message.type) {
      case 'boot':
        return handlers.problem({ kind: 'unexpected_message', messageType: 'boot' });
      case 'mint_login_code':
        return this.#mint(message.id, message.holder ?? 'window', (message.ttlSec ?? MINT_LOGIN_CODE_DEFAULT_TTL_SEC) * 1000);
      case 'stop':
        return this.#requestStop(message.reason, message.graceMs ?? STOP_DEFAULT_GRACE_MS);
      case 'owner_confirm_result':
        if (!this.#dialogs.onOwnerConfirmResult(message)) {
          handlers.problem(this.#dialogs.isLateConfirm(message.id) ? { kind: 'unknown_id', messageType: 'owner_confirm_result', late: true } : { kind: 'unknown_id', messageType: 'owner_confirm_result' });
        }
        return;
      case 'folder_picked':
        if (!this.#dialogs.onFolderPicked(message)) {
          handlers.problem(this.#dialogs.isLatePick(message.id) ? { kind: 'unknown_id', messageType: 'folder_picked', late: true } : { kind: 'unknown_id', messageType: 'folder_picked' });
        }
        return;
      case 'helper_started':
        if (!this.#helpers.onHelperStarted(message)) {
          handlers.problem(this.#helpers.isLate(message.id) ? { kind: 'unknown_id', messageType: 'helper_started', late: true } : { kind: 'unknown_id', messageType: 'helper_started' });
        }
        return;
    }
  }

  #terminalLine(text: string): void {
    if (this.#dialogs.onTerminalLine(text)) return;
    const command = text.trim();
    if (command === 'stop') return this.#requestStop('user', STOP_DEFAULT_GRACE_MS);
    if (command === 'login') return this.#terminalLogin();
    this.#opts.notice('不认识的命令。可用：login（打印新的登录地址）、stop（停止服务）');
    this.#opts.handlers.problem({ kind: 'unknown_command' });
  }

  #terminalLogin(): void {
    const port = this.startup.port;
    if (port === undefined) return this.#opts.notice('服务还没就绪，请稍后再输入 login');
    this.#mint(undefined, 'window', STANDALONE_LOGIN_CODE_TTL_SEC * 1000, (code) => this.#opts.notice(`登录地址：${loginUrl(port, code)}`));
  }

  /** id 为 undefined 是终端发起的：结果打印到终端，不写管道。 */
  #mint(id: number | undefined, holder: LoginCodeHolder, ttlMs: number, onCode?: (code: string) => void): void {
    const { handlers, write } = this.#opts;
    // void：结果经下面的回调交出；处理方失败时报告问题，不抛出。
    void handlers.mintLoginCode({ holder, ttlMs }).then(
      (minted) => {
        if (id !== undefined) write(encodePipeLine({ type: 'login_code', id, code: minted.code, expiresAt: minted.expiresAt }));
        onCode?.(minted.code);
      },
      (error: unknown) => handlers.problem({ kind: 'handler_failed', messageType: 'mint_login_code', error }),
    );
  }

  #requestStop(reason: PipeStopReason, graceMs: number): void {
    if (this.#stopRequested) return;
    this.#stopRequested = true;
    this.#opts.handlers.stop({ reason, graceMs });
  }
}
