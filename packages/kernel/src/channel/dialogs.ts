// 本人确认与选文件夹（08 第 7.5、9.2、9.4 节；02 第 8.2 节）：内核向启动者（桌面模式是外壳，单独运行是终端）要一个人的回答。
// 同一时间最多一个等待中的确认（02 第 8.1 节）；到期没人答，自己按 expired 处理，不靠外壳一定会回。
// 结果里的 busy、unavailable 是“没有送到你面前”，调用方回 409 owner_confirm_busy、owner_confirm_unavailable（或
// dialog_unavailable），也不写 service.owner_confirm_declined（02 第 8.2 节）。
// busy 有两种来源：这里已经有一个在等（立即返回），或外壳那边已有对话框开着而回了 busy（0e4850d）；对调用方是一回事。
// 单独运行时终端里要输入的字固定是“确认”，别的内容或到期都按取消（08 第 7.5 节 e52b445）。
import type { Clock } from '@product/contracts';
import {
  OWNER_CONFIRM_TERMINAL_WORD, OWNER_CONFIRM_TTL_MS, PICK_FOLDER_HOLD_MS,
  type ConfirmLevel, type OwnerConfirmResult, type RunMode, type ServiceToShell, type ShellToService,
} from '@product/protocol';

export interface OwnerConfirmAsk {
  title: string;                // 内核生成，不含模型写的文字
  body: string[];
  level: ConfirmLevel;
  ttlMs?: number;               // 默认 5 分钟
}

/**
 * confirmId：这次确认的标识，写进 service.owner_confirm_declined 的 confirmId，就是这次请求的 id（02 第 14 节），
 * 所以每个结果都有：外壳回的、自己到期、终端确认、输入关闭用请求发出时的 id；busy、unavailable 没弹出框，
 * 也各取一个新的（不写事件，只供日志对上）。
*/
export type ConfirmOutcome = { kind: 'confirmed' | 'declined' | 'expired' | 'busy' | 'unavailable'; confirmId: string };
export type PickOutcome = { kind: 'picked'; paths: string[] } | { kind: 'cancelled' } | { kind: 'unavailable' };
export interface PickFolderOptions {
  /** 调用方先不要了（网关那边请求断了、先到了时限）：按取消返回并清掉。信号发出之前就已取消的，不发 pick_folder。 */
  signal?: AbortSignal;
  /** 最长等多久；默认 PICK_FOLDER_HOLD_MS（和网关一样）。 */
  ttlMs?: number;
}
export type FolderPicked = Extract<ShellToService, { type: 'folder_picked' }>;

export interface DialogsOptions {
  mode: RunMode;
  clock: Clock;
  /** 写一条管道消息（标准输出）；只在桌面模式用。 */
  send(message: ServiceToShell): void;
  /** 给坐在终端前的人看的文字（标准错误）；只在单独运行时用。 */
  notice(text: string): void;
  /** 标准输入连着终端吗；只对单独运行有意义。 */
  hasTerminal: boolean;
}

interface PendingConfirm {
  id: string;
  abort: AbortController;
  resolve(outcome: ConfirmOutcome): void;
}

interface PendingPick {
  abort: AbortController;
  resolve(outcome: PickOutcome): void;
}

const SETTLED_CONFIRMS_KEPT = 64;

export class Dialogs {
  readonly #opts: DialogsOptions;
  readonly #picks = new Map<number, PendingPick>();
  /** 刚结束的确认的 id（有界）：迟到或重复的回话认得出是“发过的”，不是编造的。 */
  readonly #settledConfirms = new Set<string>();
  #confirm: PendingConfirm | undefined;
  #confirmSeq = 0;
  readonly #bootMs: number;
  #pickSeq = 0;
  #closed = false;

  constructor(opts: DialogsOptions) {
    this.#opts = opts;
    this.#bootMs = opts.clock.now();
  }

  ownerConfirm(ask: OwnerConfirmAsk): Promise<ConfirmOutcome> {
    // 每次调用都取一个标识（没送出去的也取），带上创建时刻：换一次启动序号从头数也不会和执行记录里旧的撞上。
    this.#confirmSeq += 1;
    const id = `oc-${String(this.#bootMs)}-${String(this.#confirmSeq)}`;
    const reachable = !this.#closed && (this.#opts.mode === 'desktop' || this.#opts.hasTerminal);
    if (!reachable) return Promise.resolve({ kind: 'unavailable', confirmId: id });
    if (this.#confirm !== undefined) return Promise.resolve({ kind: 'busy', confirmId: id });
    const ttlMs = ask.ttlMs ?? OWNER_CONFIRM_TTL_MS;
    const abort = new AbortController();
    const outcome = new Promise<ConfirmOutcome>((resolve) => {
      this.#confirm = { id, abort, resolve };
    });
    if (this.#opts.mode === 'desktop') {
      this.#opts.send({ type: 'owner_confirm', id, title: ask.title, body: ask.body, level: ask.level, expiresAt: this.#opts.clock.now() + ttlMs });
    } else {
      this.#opts.notice([`【需要你本人确认】${ask.title}`, ...ask.body, `请输入“${OWNER_CONFIRM_TERMINAL_WORD}”并回车确认；输入其他内容取消；到期没有回答也按取消。`].join('\n'));
    }
    // void：结果经上面的 promise 交出；sleep 因确认已结束而 abort 是正常结束，别的原因拒绝是缺陷，让它成为未处理的拒绝。
    void this.#opts.clock.sleep(ttlMs, abort.signal).then(
      () => this.#settleConfirm(id, 'expired'),
      (error: unknown) => {
        if (!abort.signal.aborted) throw error;
      },
    );
    return outcome;
  }

  /** 外壳回的结果；id 不认识（已结束、已过期、编造的）返回 false。 */
  onOwnerConfirmResult(result: OwnerConfirmResult): boolean {
    return this.#settleConfirm(result.id, result.decision);
  }

  /** 单独运行时终端里来的一行：有确认在等就是它的答案（返回 true），否则不归这里。 */
  onTerminalLine(line: string): boolean {
    const pending = this.#confirm;
    if (pending === undefined) return false;
    return this.#settleConfirm(pending.id, line.trim() === OWNER_CONFIRM_TERMINAL_WORD ? 'confirmed' : 'declined');
  }

  /**
   * 请外壳弹文件夹选择框。到时限（默认 PICK_FOLDER_HOLD_MS）、调用方给的信号取消、同一时间已经挂着一个（外壳同样只开一个，
   * 新的回取消），都按 cancelled 返回；单独运行、输入已关闭按 unavailable。
   */
  pickFolder(purpose: string, multiple: boolean, options: PickFolderOptions = {}): Promise<PickOutcome> {
    if (this.#closed || this.#opts.mode !== 'desktop') return Promise.resolve({ kind: 'unavailable' });
    const { signal } = options;
    if (signal?.aborted === true || this.#picks.size > 0) return Promise.resolve({ kind: 'cancelled' });
    this.#pickSeq += 1;
    const id = this.#pickSeq;
    const abort = new AbortController();
    const outcome = new Promise<PickOutcome>((resolve) => {
      this.#picks.set(id, { abort, resolve });
    });
    this.#opts.send({ type: 'pick_folder', id, purpose, multiple });
    const cancel = (): void => {
      this.#settlePick(id, { kind: 'cancelled' });
    };
    signal?.addEventListener('abort', cancel, { once: true, signal: abort.signal });
    // void：结果经上面的 promise 交出；sleep 因选择已结束而 abort 是正常结束，别的原因拒绝是缺陷，让它成为未处理的拒绝。
    void this.#opts.clock.sleep(options.ttlMs ?? PICK_FOLDER_HOLD_MS, abort.signal).then(cancel, (error: unknown) => {
      if (!abort.signal.aborted) throw error;
    });
    return outcome;
  }

  /** 外壳回的选择结果；序号不认识（已结束、编造的）返回 false。 */
  onFolderPicked(message: FolderPicked): boolean {
    return this.#settlePick(message.id, message.paths === null ? { kind: 'cancelled' } : { kind: 'picked', paths: message.paths });
  }

  /** 这个序号发出过选文件夹的请求、现在已经结束：外壳迟到或重复的回话，不是编造的。 */
  isLatePick(id: number): boolean {
    return Number.isInteger(id) && id >= 1 && id <= this.#pickSeq && !this.#picks.has(id);
  }

  /** 这个确认刚结束不久：外壳迟到或重复的回话。 */
  isLateConfirm(id: string): boolean {
    return this.#settledConfirms.has(id);
  }

  /** 输入关了（外壳不在了、终端关了）：等着的确认按拒绝结束，等着的选择框按不可用结束，之后都不可用。 */
  inputClosed(): void {
    this.#closed = true;
    const pending = this.#confirm;
    if (pending !== undefined) this.#settleConfirm(pending.id, 'declined');
    for (const id of [...this.#picks.keys()]) this.#settlePick(id, { kind: 'unavailable' });
  }

  #settleConfirm(id: string, kind: ConfirmOutcome['kind']): boolean {
    const pending = this.#confirm;
    if (pending?.id !== id) return false;
    this.#confirm = undefined;
    this.#settledConfirms.add(id);
    if (this.#settledConfirms.size > SETTLED_CONFIRMS_KEPT) {
      const [oldest] = this.#settledConfirms;
      if (oldest !== undefined) this.#settledConfirms.delete(oldest);
    }
    pending.abort.abort(new Error('本人确认已结束'));
    pending.resolve({ kind, confirmId: pending.id });
    return true;
  }

  #settlePick(id: number, outcome: PickOutcome): boolean {
    const pending = this.#picks.get(id);
    if (pending === undefined) return false;
    this.#picks.delete(id);
    pending.abort.abort(new Error('选文件夹已结束'));
    pending.resolve(outcome);
    return true;
  }
}
