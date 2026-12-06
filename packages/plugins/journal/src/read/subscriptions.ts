// Subscription (01 Section 6.5 Step 8, Section 8.1): after the breakpoint is completed, then pushed in real time, in order of serial number, without repetition; push always after the drop.
// The real-time portion is attached to the notification after the submission of the written side group. The latest reported event leaves a section in the memory where the breakpoint is located and the memory is replaced directly;
// Early from storage to page-by-page, then to end in real time... Too much backlog is cut off (see figure II).resync) Portal interface (08).
import type { JournalStore } from '@product/contracts';
import type { EventEnvelope, Seq } from '@product/protocol';
import { asError } from '../writer/errors.js';
import { readPages } from './pages.js';

export const DEFAULT_RECENT_LIMIT = 1000;

interface Subscriber { cursor: Seq; active: boolean; live: boolean; readonly sink: (e: EventEnvelope) => void }

/** The subscriber ' s own error does not affect writing and other subscribers: step out, process and test can be seen.*/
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

  /** Write one set of drops on one side and then set it up once (events Order it in order.*/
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
    void this.#catchUp(subscriber); // (b) Different: the backup is done in the back and the subscription is cancelled and stopped; catchUp Deal with your own mistakes.
    return () => {
      subscriber.active = false;
      this.#subscribers.delete(subscriber);
    };
  }

  async #catchUp(subscriber: Subscriber): Promise<void> {
    try {
      await Promise.resolve(); // Jean.subscribe () Return to the backup and the subscriber will not receive the cancellation until he has the cancellation function.
      while (subscriber.active && subscriber.cursor < this.#head()) {
        const firstRecent = this.#recent[0]?.seq ?? this.#head() + 1;
        if (subscriber.cursor + 1 >= firstRecent) break;
        for await (const event of readPages(this.#store, subscriber.cursor, Math.min(firstRecent - 1, this.#head()))) {
          if (!subscriber.active) return;
          deliver(subscriber, event);
        }
      }
      // There's no room between here and the time of the transition to real time.await: Subsequent submissions are completed committed () Delivery. 11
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
