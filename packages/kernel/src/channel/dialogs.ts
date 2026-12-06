// I confirm that a person's answer is required for the kernel starter (the desktop mode is the shell and the stand-alone is the terminal).
// Up to one confirmation pending at the same time (02 § 8.1); no answer due, press yourself expired Deal with it. It's not the shell.
// In the end, busy, unavailable It's "not delivered to you." Call the phone.owner_confirm_busy, owner_confirm_unavailable (or
// dialog_unavailable♪ And I don't write ♪service.owner_confirm_declined (02 Section 8.2)
// busy There are two sources: one is waiting (go right back), or the dialogue box is open on the outer shell.busy (0e4850d- It's one thing to call.
// The word to be entered in the separate running time terminal is fixed as "confirm" and all other contents or expirys are cancelled (08 Section 7.5)e52b445).
import type { Clock } from '@product/contracts';
import {
  OWNER_CONFIRM_TERMINAL_WORD, OWNER_CONFIRM_TTL_MS, PICK_FOLDER_HOLD_MS,
  type ConfirmLevel, type OwnerConfirmResult, type RunMode, type ServiceToShell, type ShellToService,
} from '@product/protocol';

export interface OwnerConfirmAsk {
  title: string;                // kernel generation, without modeled text
  body: string[];
  level: ConfirmLevel;
  ttlMs?: number;               // Default 5 Minutes
}

/**
 * confirmId: This confirmation mark, write in service.owner_confirm_declined It's...confirmId This is the request.id (02 Section 14),
 * So each result is: the shell returns, it's due, the terminal confirms, the one entered when the request was sent for the shutdown.id; busy, unavailable I'm not gonna pop up.
 * Take a new one.
*/
export type ConfirmOutcome = { kind: 'confirmed' | 'declined' | 'expired' | 'busy' | 'unavailable'; confirmId: string };
export type PickOutcome = { kind: 'picked'; paths: string[] } | { kind: 'cancelled' } | { kind: 'unavailable' };
export interface PickFolderOptions {
  /** Caller not first. (Gun's request is broken, time is reached): Undo it and clear it.pick_folder. */
  signal?: AbortSignal;
  /** maximum length; default PICK_FOLDER_HOLD_MS Same as the gateway.*/
  ttlMs?: number;
}
export type FolderPicked = Extract<ShellToService, { type: 'folder_picked' }>;

export interface DialogsOptions {
  mode: RunMode;
  clock: Clock;
  /** Write a conduit message (standard output); only in desktop mode.*/
  send(message: ServiceToShell): void;
  /** Text for people sitting in front of the terminal (standard error); only for stand-alone running.*/
  notice(text: string): void;
  /** Standard input attached to terminal; meaningful only for stand-alone operations.*/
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
  /** Just the end of the confirmation.id (Broadside): Late or repeated responses recognize "done" and not made up.*/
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
    // Every call is marked (and not sent out) with a creation date: a start number is changed from the top to the old crash in the execution record.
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
    // void: Results passed above promise (a) Handing over; sleep As of the confirmation of closure abort It's normal. It's not because it's flawed. It's not a valid rejection.
    void this.#opts.clock.sleep(ttlMs, abort.signal).then(
      () => this.#settleConfirm(id, 'expired'),
      (error: unknown) => {
        if (!abort.signal.aborted) throw error;
      },
    );
    return outcome;
  }

  /** (b) The result of the shell return; id No. (over, out, made up)false. */
  onOwnerConfirmResult(result: OwnerConfirmResult): boolean {
    return this.#settleConfirm(result.id, result.decision);
  }

  /** A line from the stand-alone running time terminal: confirmation is the answer.true I'm not going back here.*/
  onTerminalLine(line: string): boolean {
    const pending = this.#confirm;
    if (pending === undefined) return false;
    return this.#settleConfirm(pending.id, line.trim() === OWNER_CONFIRM_TERMINAL_WORD ? 'confirmed' : 'declined');
  }

  /**
   * Please select the shell folder box. to the time limit (default)PICK_FOLDER_HOLD_MS The caller's signal is canceled, and one has been hung at the same time (the shell is also open only one,
   * New Cancel) Press cancelled returns;run alone, enter closed press unavailable.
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
    // void: Results passed above promise (a) Handing over; sleep♪ 'Cause the choice is over ♪abort It's normal. It's not because it's flawed. It's not a valid rejection.
    void this.#opts.clock.sleep(options.ttlMs ?? PICK_FOLDER_HOLD_MS, abort.signal).then(cancel, (error: unknown) => {
      if (!abort.signal.aborted) throw error;
    });
    return outcome;
  }

  /** Select results of shell return; serial number unknown (over, made up) returns false. */
  onFolderPicked(message: FolderPicked): boolean {
    return this.#settlePick(message.id, message.paths === null ? { kind: 'cancelled' } : { kind: 'picked', paths: message.paths });
  }

  /** This serial number sends out a request for a folder that is now over: the response to the late or repeated shell is not made up.*/
  isLatePick(id: number): boolean {
    return Number.isInteger(id) && id >= 1 && id <= this.#pickSeq && !this.#picks.has(id);
  }

  /** This confirmation was just over: the shell was late or repeated.*/
  isLateConfirm(id: string): boolean {
    return this.#settledConfirms.has(id);
  }

  /** Input off (shell gone, terminal off): Waiting for confirmation to end by refusal, waiting for the selection box to end by not being available, then not being available.*/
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
