// 手动推进的 ClientClock：时间只随 advance 前进，到期的定时器按到期先后执行（CR-08，11 第 4.2 节：测试里不用真实等待）。
// 网络是真的（回环上的假本机接口），测试按事件等：timer(ms) 等 client 设下一个 ms 毫秒的定时器。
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

  /** 往前推 ms；到期的定时器按到期先后（同时到期按设定先后）逐个执行，执行时 now() 是它的到期时间。 */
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

  /** 往前推 ms 但不执行定时器：页面在后台时浏览器会压住定时器，回到前台那一刻就是这样。 */
  suspend(ms: number): void {
    this.#now += ms;
  }

  /** 等到有一个 ms 毫秒的定时器在等着（已经有了就立刻返回）。 */
  timer(ms: number): Promise<void> {
    if (this.#timers.some((timer) => timer.delay === ms)) return Promise.resolve();
    return new Promise((resolve) => {
      this.#waiters.push({ delay: ms, resolve });
    });
  }

  /** 还在等的定时器的时长，按设定先后。 */
  pending(): number[] {
    return this.#timers.map((timer) => timer.delay);
  }
}
