// Route A"Auxiliary process initiated for forwarding" (08 § 9.2)start_helper ↔ helper_started; 06b Section 2.2.
// Authorisation of experiments X0-02 Before we conclude, the shell is right.start_helper All right, all right.ok:false, error" as "unsupported"Here, you'll recognize it as unsupported,
// And really startup failed.failed Separate; real start is done by the shell, and only requests are sent here, and results are received by serial number.
// Password (Class)secret) is a one-time key: write in the conduit, not log, and do not put any results or reports.
import { HELPER_UNSUPPORTED_ERROR, type RunMode, type ServiceToShell, type ShellToService } from '@product/protocol';

export type HelperOutcome =
  | { kind: 'started'; pid?: number }
  | { kind: 'unsupported' }                    // The shell is clearly not supported (the authorized experiment is inconclusive)
  | { kind: 'failed'; error: string }          // - Has the shell tried or not?error It's the shell code.
  | { kind: 'unavailable' };                   // No shell to ask: run alone, input closed

export type HelperStarted = Extract<ShellToService, { type: 'helper_started' }>;

export interface HelperRequestsOptions {
  mode: RunMode;
  /** Write a conduit message (standard output); only in desktop mode.*/
  send(message: ServiceToShell): void;
}

export class HelperRequests {
  readonly #opts: HelperRequestsOptions;
  readonly #pending = new Map<number, (outcome: HelperOutcome) => void>();
  #seq = 0;
  #closed = false;

  constructor(opts: HelperRequestsOptions) {
    this.#opts = opts;
  }

  start(port: number, secret: string): Promise<HelperOutcome> {
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new RangeError('port 要在 1 至 65535 之间');
    if (secret.length === 0) throw new RangeError('secret 不能为空');
    if (this.#closed || this.#opts.mode !== 'desktop') return Promise.resolve({ kind: 'unavailable' });
    this.#seq += 1;
    const id = this.#seq;
    const outcome = new Promise<HelperOutcome>((resolve) => {
      this.#pending.set(id, resolve);
    });
    this.#opts.send({ type: 'start_helper', id, port, secret });
    return outcome;
  }

  /** Results of shell return; serial number unknown (over, made up) returns false. */
  onHelperStarted(message: HelperStarted): boolean {
    const resolve = this.#pending.get(message.id);
    if (resolve === undefined) return false;
    this.#pending.delete(message.id);
    if (message.ok) resolve(message.pid === undefined ? { kind: 'started' } : { kind: 'started', pid: message.pid });
    else if (message.error === HELPER_UNSUPPORTED_ERROR) resolve({ kind: 'unsupported' });
    else resolve({ kind: 'failed', error: message.error ?? 'unknown' });
    return true;
  }

  /** This serial number has been requested and is now over: the response to the late or repeated shell is not made up.*/
  isLate(id: number): boolean {
    return Number.isInteger(id) && id >= 1 && id <= this.#seq && !this.#pending.has(id);
  }

  /** Input off: Waiting for the end of the press, not after.*/
  inputClosed(): void {
    this.#closed = true;
    for (const resolve of this.#pending.values()) resolve({ kind: 'unavailable' });
    this.#pending.clear();
  }
}
