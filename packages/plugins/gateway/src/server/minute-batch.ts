// Merge in minutes (Section 1.1 of 08 Visit log, 5.4)api.auth_rejected One in one minute, one in one, with the number, and the whole series in one minute.
// It's only inoculated.Clock (CR-08- Give them what they haven't given up.
import type { Clock } from '@product/contracts';
import type { EpochMs } from '@product/protocol';

export const MINUTE_MS = 60_000;

export interface Batched<V> { readonly value: V; count: number }

export class MinuteBatch<V> {
  readonly #clock: Clock;
  readonly #emit: (entries: readonly Batched<V>[], windowStart: EpochMs) => void;
  #entries = new Map<string, Batched<V>>();
  #windowStart: EpochMs | undefined;
  #timer: AbortController | undefined;

  constructor(clock: Clock, emit: (entries: readonly Batched<V>[], windowStart: EpochMs) => void) {
    this.#clock = clock;
    this.#emit = emit;
  }

  /** Remember the key when it first appears value, and then only add a few.*/
  add(key: string, value: V): void {
    const now = this.#clock.now();
    if (this.#windowStart !== undefined && now >= this.#windowStart + MINUTE_MS) this.flush();
    if (this.#windowStart === undefined) this.#open(now);
    const found = this.#entries.get(key);
    if (found === undefined) this.#entries.set(key, { value, count: 1 });
    else found.count += 1;
  }

  flush(): void {
    this.#timer?.abort(new Error('这一分钟已交出'));
    this.#timer = undefined;
    const windowStart = this.#windowStart;
    const entries = [...this.#entries.values()];
    this.#entries = new Map();
    this.#windowStart = undefined;
    if (windowStart !== undefined && entries.length > 0) this.#emit(entries, windowStart);
  }

  #open(now: EpochMs): void {
    this.#windowStart = now;
    const timer = new AbortController();
    this.#timer = timer;
    // void: hand over the batch by point; flush Canceling is the end of the expectations, and the rest of the mistakes make it an unprocessed rejection.
    void this.#clock.sleep(MINUTE_MS, timer.signal).then(() => {
      if (this.#timer === timer) this.flush();
    }, (error: unknown) => {
      // Expected failure: this batch has been handed over ahead of schedule pending cancellation.
      if (!timer.signal.aborted) throw error;
    });
  }
}
