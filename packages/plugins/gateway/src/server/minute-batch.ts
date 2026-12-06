// 按分钟合并（08 第 1.1 节的访问日志、5.4 的 api.auth_rejected）：同一个键在一分钟里只记一份、带次数，分钟一到整批交出。
// 定时只经注入的 Clock（CR-08）；停止时把没交出的一批立刻交出。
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

  /** 键第一次出现时记下 value，之后只加次数。 */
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
    // void：到点自己交出这一批；被 flush 取消是预期的结束，其余错误让它成为未处理的拒绝。
    void this.#clock.sleep(MINUTE_MS, timer.signal).then(() => {
      if (this.#timer === timer) this.flush();
    }, (error: unknown) => {
      // 预期失败：这一批已被提前交出，等待被取消。
      if (!timer.signal.aborted) throw error;
    });
  }
}
