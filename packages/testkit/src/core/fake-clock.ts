// FakeClock（11 第 4.2、7.2 节）：实现 contracts 的 Clock。now() 可以 jump（模拟回拨、休眠唤醒）；sleep() 只随 advance 前进：
// 已排定的等待按虚拟的经过时间算，回拨不会让它晚到，前跳也不会让它早到（CR-08；I-21 的测试靠它）。
import type { Clock } from '@product/contracts';
import type { EpochMs } from '@product/protocol';

interface Sleeper { readonly due: number; readonly order: number; readonly wake: () => void }

/** 默认起点：一个固定的毫秒时间，测试之间可比。 */
export const FAKE_CLOCK_START: EpochMs = 1_790_000_000_000;

function finite(what: string, value: number): void {
  if (!Number.isFinite(value)) throw new RangeError(`${what}要是有限数，实际是 ${value}`);
}

// 让出到下一轮事件循环：被唤醒的代码只做内存里的事时，它的后续（含新排的 sleep）在这之前都跑完了。不是按时间等，不经 Clock。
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

  /** 只改 now()，已排定的等待不动。 */
  jump(deltaMs: number): void {
    finite('jump 的时长', deltaMs);
    this.#offset += deltaMs;
  }

  /** 还在等的 sleep 个数。 */
  pending(): number {
    return this.#sleepers.length;
  }

  /** 最早一个还在等的 sleep 离现在还有多少毫秒（按虚拟的经过时间，jump 不影响）；没有在等的为 undefined。快进时一步拨到它。 */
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

  /** 虚拟时间前进 ms：到期的等待按到期先后（同时到期按排定先后）逐个放行，放行时 now() 是它的到期时刻。 */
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
