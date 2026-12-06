// FakeClock (11 Section 4.2,7.2) Achieved contracts It's...Clock.now () Yes jump ( simulated callback, hibernation awakening); sleep () Only with advance Forward:
// Scheduled waiting times are based on virtual time lapses, and callbacks will not make it late or early before jumping (CR-08; I-21 The test is on it.
import type { Clock } from '@product/contracts';
import type { EpochMs } from '@product/protocol';

interface Sleeper { readonly due: number; readonly order: number; readonly wake: () => void }

/** Default starting point: a fixed millisecond time, comparable between tests.*/
export const FAKE_CLOCK_START: EpochMs = 1_790_000_000_000;

function finite(what: string, value: number): void {
  if (!Number.isFinite(value)) throw new RangeError(`${what}要是有限数，实际是 ${value}`);
}

// Let's go out to the next cycle of events: when the awakening code is only about what's in the memory, it's the follow-up.sleep It's all over before that. Not by time, no.Clock.
const nextTurn = (): Promise<void> => new Promise((resolve) => {
  setImmediate(resolve);
});

export class FakeClock implements Clock {
  #offset: number;
  #elapsed = 0;
  #order = 0;
  #sleepers: Sleeper[] = [];

  constructor(start: EpochMs = FAKE_CLOCK_START) {
    finite('起点', start);
    this.#offset = start;
  }

  now(): EpochMs {
    return this.#offset + this.#elapsed;
  }

  /** Change only now () Scheduled waiting.*/
  jump(deltaMs: number): void {
    finite('jump 的时长', deltaMs);
    this.#offset += deltaMs;
  }

  /** We're waiting.sleep Numbers.*/
  pending(): number {
    return this.#sleepers.length;
  }

  /** The first one is still waiting.sleep How many milliseconds are left (by virtual passage)?jump Not affected; not waiting for undefined..to move it in one step.*/
  nextDue(): number | undefined {
    if (this.#sleepers.length === 0) return undefined;
    return Math.min(...this.#sleepers.map((sleeper) => sleeper.due)) - this.#elapsed;
  }

  sleep(ms: number, signal: AbortSignal): Promise<void> {
    finite('sleep 的时长', ms);
    if (signal.aborted) return Promise.reject(signal.reason);
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const onAbort = (): void => {
        this.#sleepers = this.#sleepers.filter((sleeper) => sleeper !== entry);
        reject(signal.reason);
      };
      const entry: Sleeper = {
        due: this.#elapsed + ms,
        order: this.#order,
        wake: () => {
          signal.removeEventListener('abort', onAbort);
          resolve();
        },
      };
      this.#order += 1;
      this.#sleepers.push(entry);
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  /** Virtual Time Forward ms: the waiting period is released individually in the order of expiry (and in the order of expiry) and on the occasion of release now ( ) It's due.*/
  advance(ms: number): Promise<void> {
    finite('advance 的时长', ms);
    if (ms < 0) throw new RangeError(`advance 不能倒退，实际是 ${ms}；回拨用 jump`);
    return this.#runUntil(this.#elapsed + ms);
  }

  async #runUntil(target: number): Promise<void> {
    for (;;) {
      await nextTurn();
      const due = this.#sleepers.filter((sleeper) => sleeper.due <= target).sort((a, b) => a.due - b.due || a.order - b.order)[0];
      if (due === undefined) break;
      this.#sleepers = this.#sleepers.filter((sleeper) => sleeper !== due);
      this.#elapsed = due.due;
      due.wake();
    }
    this.#elapsed = target;
  }
}
