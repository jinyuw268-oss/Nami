// 订阅（01 第 6.5 节第 8 步、第 8.1 节）：先补发断点之后的，再实时推送，按序号升序、不重复；推送永远在落盘之后。
// 实时的部分挂在写入一侧成组提交后的通知上。最近提交的事件留一段在内存里，断点落在其中就直接从内存补发；
// 更早的从存储按页补发，补到当时的末尾再转成实时。积压太多时断开（resync）归本机接口（08）。
import type { JournalStore } from '@product/contracts';
import type { EventEnvelope, Seq } from '@product/protocol';
import { asError } from '../writer/errors.js';
import { readPages } from './pages.js';

export const DEFAULT_RECENT_LIMIT = 1000;

interface Subscriber { cursor: Seq; active: boolean; live: boolean; readonly sink: (e: EventEnvelope) => void }

/** 订阅者自己出错不影响写入和别的订阅者：异步抛出，让进程和测试照样看得到。 */
function deliver(subscriber: Subscriber, event: EventEnvelope): void {
  subscriber.cursor = event.seq;
  try {
    subscriber.sink(event);
  } catch (thrown) {
    queueMicrotask(() => {
      throw asError(thrown);
    });
  }
}

export class Subscriptions {
  readonly #store: JournalStore;
  readonly #head: () => Seq;
  readonly #recentLimit: number;
  readonly #subscribers = new Set<Subscriber>();
  #recent: EventEnvelope[] = [];

  constructor(store: JournalStore, head: () => Seq, recentLimit = DEFAULT_RECENT_LIMIT) {
    if (!Number.isSafeInteger(recentLimit) || recentLimit < 1) throw new RangeError(`recentLimit 要是正整数，收到 ${recentLimit}`);
    this.#store = store;
    this.#head = head;
    this.#recentLimit = recentLimit;
  }

  /** 写入一侧每组落盘后调一次（events 按序号排好）。 */
  committed(events: readonly EventEnvelope[]): void {
    this.#recent = [...this.#recent, ...events].slice(-this.#recentLimit);
    for (const subscriber of [...this.#subscribers]) {
      if (!subscriber.live) continue;
      for (const event of events) {
        if (!subscriber.active) break;
        if (event.seq > subscriber.cursor) deliver(subscriber, event);
      }
    }
  }

  subscribe(afterSeq: Seq, sink: (e: EventEnvelope) => void): () => void {
    if (!Number.isSafeInteger(afterSeq) || afterSeq < 0) throw new RangeError(`断点要是非负整数，收到 ${afterSeq}`);
    const subscriber: Subscriber = { cursor: afterSeq, active: true, live: false, sink };
    this.#subscribers.add(subscriber);
    void this.#catchUp(subscriber); // 不等：补发在后台进行，取消订阅即停；#catchUp 自己处理出错。
    return () => {
      subscriber.active = false;
      this.#subscribers.delete(subscriber);
    };
  }

  async #catchUp(subscriber: Subscriber): Promise<void> {
    try {
      await Promise.resolve(); // 让 subscribe() 先返回再补发，订阅者拿到取消函数之前不会收到事件。
      while (subscriber.active && subscriber.cursor < this.#head()) {
        const firstRecent = this.#recent[0]?.seq ?? this.#head() + 1;
        if (subscriber.cursor + 1 >= firstRecent) break;
        for await (const event of readPages(this.#store, subscriber.cursor, Math.min(firstRecent - 1, this.#head()))) {
          if (!subscriber.active) return;
          deliver(subscriber, event);
        }
      }
      // 从这里到转成实时之间不能有 await：之后的提交都经 committed() 推送。
      for (const event of this.#recent) {
        if (!subscriber.active) return;
        if (event.seq > subscriber.cursor) deliver(subscriber, event);
      }
      subscriber.live = true;
    } catch (error) {
      subscriber.active = false;
      this.#subscribers.delete(subscriber);
      queueMicrotask(() => {
        throw asError(error);
      });
    }
  }
}
