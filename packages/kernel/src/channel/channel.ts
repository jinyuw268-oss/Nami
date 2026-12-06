// kernel tunnel module (02 Section 8.2; 08 Section 9): The only line between the service of this machine and the starter (shell or terminal).
// Desktop mode: standard input is from the shell JSON Lines (the first line must be boot The standard output is written for the shell.JSON Okay.
// Run alone: Standard input is terminal, only recognized login, stop Two orders and answers to the confirmation; handshakes are written in standard output.
// Don't touch it here.process standard input output: who's going to connect them in?write, notice, feed It's determined by the kernel entrance, so all of it can be measured by false input output.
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
  | { kind: 'invalid_line'; issues: readonly SchemaIssue[] }                       // Paths and description only, not value (possibly password)
  | { kind: 'unexpected_message'; messageType: ShellToService['type'] }
  // late This: id Request sent, terminated (expired, cancelled, returned) -- response to late or repeated shell, ignored or not wrong.
  // No, I'm not.late It's never been sent.id No path, login, password.
  | { kind: 'unknown_id'; messageType: 'owner_confirm_result' | 'folder_picked' | 'helper_started'; late?: true }
  | { kind: 'unknown_command' }
  | { kind: 'handler_failed'; messageType: 'mint_login_code'; error: unknown };

export interface ChannelHandlers {
  /** Casting login code.ttlSec It's seconds.AuthService ms: Conversion only at this end of the tunnel (Section 9.2).*/
  mintLoginCode(request: { holder: LoginCodeHolder; ttlMs: number }): Promise<{ code: string; expiresAt: number }>;
  /** Request a graceful halt; the passage will be only once.*/
  stop(request: { reason: PipeStopReason; graceMs: number }): void;
  /** Received from the State party which should not have received or read it; does not contain the original language.*/
  problem(problem: ChannelProblem): void;
}

export interface ChannelOptions {
  mode: RunMode;
  clock: Clock;
  /** Write standard output (one line per message, line replaced).*/
  write(text: string): void;
  /** Text written to people in front of the terminal (standard error).*/
  notice(text: string): void;
  /** Standard input attached to terminal; meaningful only for stand-alone operations (Section 9.4).*/
  hasTerminal: boolean;
  handlers: ChannelHandlers;
  maxLineChars?: number;
}

export class Channel {
  /** Handshake: starting, ready, failed, stopping, components. */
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

  /** Desktop mode: results of the opening of the password level (5 seconds from creation of the channel).*/
  awaitBoot(): Promise<BootOutcome> {
    if (this.#bootOutcome === undefined) throw new Error('只有桌面模式有启动口令关口');
    return this.#bootOutcome;
  }

  ownerConfirm(ask: OwnerConfirmAsk): Promise<ConfirmOutcome> {
    return this.#dialogs.ownerConfirm(ask);
  }

  /** Route A": Please initiate secondary procedures for the shell. Authorise the shell to return before the experiment has concluded.unsupported;run alone, input closed back unavailable. */
  startHelper(port: number, secret: string): Promise<HelperOutcome> {
    return this.#helpers.start(port, secret);
  }

  /** Select Folder: To Time (To Time)PICK_FOLDER_HOLD_MS The signal's off. We've got one hanging.cancelled;run alone, input closed back unavailable. */
  pickFolder(purpose: string, multiple: boolean, options?: PickFolderOptions): Promise<PickOutcome> {
    return this.#dialogs.pickFolder(purpose, multiple, options);
  }

  /** Standard input has a piece of text.*/
  feed(chunk: string): void {
    for (const item of this.#splitter.push(chunk)) this.#handle(item);
  }

  /** Standard input is off. Desktop mode press in 5 seconds shell Request to stop (Section 9.3 of 08); run alone (Section 9.3)Ctrl-D I shouldn't have killed the service.*/
  inputClosed(): void {
    for (const item of this.#splitter.end()) this.#handle(item);
    this.#dialogs.inputClosed();
    this.#helpers.inputClosed();
    const gate = this.#gate;
    if (gate === undefined) return;
    if (gate.result === undefined) return gate.inputClosed();
    if (!gate.result.ok) return;
    const abort = new AbortController();
    // void: The result is the caller to the processor stop; sleep It's just here. It's not gonna be.abort It's a defect to refuse, to make it an unprocessed refusal.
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

  /** id Yes undefined It's the terminal. The result is printed to the terminal, not the pipe.*/
  #mint(id: number | undefined, holder: LoginCodeHolder, ttlMs: number, onCode?: (code: string) => void): void {
    const { handlers, write } = this.#opts;
    // void: the result is handed over in a reverse manner; the problem is reported if the handler fails, and not thrown out.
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
