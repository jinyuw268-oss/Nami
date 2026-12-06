// Start password for desktop mode (08 Section 9.2): The first line of standard input must be boot I got it in five seconds. First line's not.boot,
// I'm not even getting a password.boot_secret_missing Exit. Only once, not in the log, not in the wrong message.
import type { Clock } from '@product/contracts';
import { BOOT_TIMEOUT_MS, parseShellToServiceLine } from '@product/protocol';

export type BootFailureReason = 'timeout' | 'input_closed' | 'not_boot' | 'unreadable_line';
export type BootOutcome =
  | { ok: true; bootSecret: string }
  | { ok: false; failure: 'boot_secret_missing'; reason: BootFailureReason };

export class BootGate {
  readonly #clock: Clock;
  readonly #timeoutMs: number;
  readonly #abort = new AbortController();
  #settle: ((outcome: BootOutcome) => void) | undefined;
  #result: BootOutcome | undefined;

  constructor(clock: Clock, timeoutMs: number = BOOT_TIMEOUT_MS) {
    this.#clock = clock;
    this.#timeoutMs = timeoutMs;
  }

  /** Start timing and wait for results; only one change.*/
  wait(): Promise<BootOutcome> {
    if (this.#settle !== undefined) throw new Error('BootGate.wait 只能调一次');
    const outcome = new Promise<BootOutcome>((resolve) => {
      this.#settle = resolve;
    });
    // void: Results passed above promise (a) Handing over; sleep I'm not sure I'm going to be able to do this.abort And refusal is normal, and the other reason for rejection is faulty, making it unprocessed.
    void this.#clock.sleep(this.#timeoutMs, this.#abort.signal).then(
      () => this.#finish({ ok: false, failure: 'boot_secret_missing', reason: 'timeout' }),
      (error: unknown) => {
        if (!this.#abort.signal.aborted) throw error;
      },
    );
    return outcome;
  }

  /** Standard input, first row.*/
  firstLine(line: string): void {
    const parsed = parseShellToServiceLine(line);
    if (!parsed.ok) return this.#finish({ ok: false, failure: 'boot_secret_missing', reason: 'unreadable_line' });
    if (parsed.value.type !== 'boot') return this.#finish({ ok: false, failure: 'boot_secret_missing', reason: 'not_boot' });
    this.#finish({ ok: true, bootSecret: parsed.value.bootSecret });
  }

  /** First line is too long to read.*/
  unreadable(): void {
    this.#finish({ ok: false, failure: 'boot_secret_missing', reason: 'unreadable_line' });
  }

  inputClosed(): void {
    this.#finish({ ok: false, failure: 'boot_secret_missing', reason: 'input_closed' });
  }

  /** Before it came out, undefined"Does the line in the back of this block need to be handled?"*/
  get result(): BootOutcome | undefined {
    return this.#result;
  }

  #finish(outcome: BootOutcome): void {
    if (this.#result !== undefined) return;
    if (this.#settle === undefined) throw new Error('BootGate 要先调 wait');
    this.#result = outcome;
    this.#abort.abort(new Error('启动口令关口已结束'));
    this.#settle(outcome);
  }
}
