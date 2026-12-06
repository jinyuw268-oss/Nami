// Manually advanced.ClientClock: Time only advance Forward, timer due is executed in due order (in due order)CR-08 11 Section 4.2: No real waiting in the test)
// The network is real. Tests are based on events, etc.: timer (ms) Wait client Set Next ms M-sec timer.
import type { ClientClock } from '../../src/index.js';

interface Timer { readonly handle: number; readonly at: number; readonly delay: number; readonly fn: () => void }

export class FakeClock implements ClientClock {
  #now: number;
  #nextHandle = 1;
  #timers: Timer[] = [];
  #waiters: { delay: number; resolve: () => void }[] = [];

  constructor(start = 1_790_000_000_000) {
    this.#now = start;
  }

  now(): number {
    return this.#now;
  }

  setTimeout(fn: () => void, ms: number): number {
    const handle = this.#nextHandle;
    this.#nextHandle += 1;
    this.#timers.push({ handle, at: this.#now + ms, delay: ms, fn });
    for (const waiter of this.#waiters.filter((candidate) => candidate.delay === ms)) waiter.resolve();
    this.#waiters = this.#waiters.filter((candidate) => candidate.delay !== ms);
    return handle;
  }

  clearTimeout(handle: number): void {
    this.#timers = this.#timers.filter((timer) => timer.handle !== handle);
  }

  /** Push forward.ms;timers due are executed individually in the order of expiry (and in the order of default) and at the time of execution now ( ) Is the time it's due.*/
  advance(ms: number): void {
    const target = this.#now + ms;
    for (;;) {
      const due = this.#timers.filter((timer) => timer.at <= target).sort((a, b) => a.at - b.at || a.handle - b.handle)[0];
      if (due === undefined) break;
      this.#timers = this.#timers.filter((timer) => timer !== due);
      this.#now = Math.max(this.#now, due.at);
      due.fn();
    }
    this.#now = target;
  }

  /** Push forward.ms But do not execute the timer: the page while in the backstage will hold the timer down, as it was at the moment of return to the front desk.*/
  suspend(ms: number): void {
    this.#now += ms;
  }

  /** Wait till there's one.ms The millisecond timer is waiting.*/
  timer(ms: number): Promise<void> {
    if (this.#timers.some((timer) => timer.delay === ms)) return Promise.resolve();
    return new Promise((resolve) => {
      this.#waiters.push({ delay: ms, resolve });
    });
  }

  /** The timer is still waiting, in order of course.*/
  pending(): number[] {
    return this.#timers.map((timer) => timer.delay);
  }
}
