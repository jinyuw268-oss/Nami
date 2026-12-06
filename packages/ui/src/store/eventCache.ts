// 依据面板取事件（07 第 9.1 节）：events.list?seqs=，每次至多 200 条，取回的永久缓存（事件不可变）。
// 同一条同时有人要只取一次；记录里没有的序号（被清理）不当成取到了，下次还会再问。失败原样抛给调用方，不留半截缓存。
import { EVENTS_LIST_LIMITS, type EventEnvelope, type EventsPage, type Seq } from '@product/protocol';

export interface EventCache {
  /** 按序号从小到大交回取到的事件；没有的跳过。 */
  get(seqs: readonly Seq[]): Promise<EventEnvelope[]>;
}

export function createEventCache(fetchPage: (seqs: Seq[]) => Promise<EventsPage>): EventCache {
  const have = new Map<Seq, EventEnvelope>();
  const inflight = new Map<Seq, Promise<void>>();

  function fetchChunk(chunk: Seq[]): Promise<void> {
    const run = fetchPage(chunk).then((page) => {
      for (const event of page.events) have.set(event.seq, event);
    }).finally(() => {
      for (const seq of chunk) inflight.delete(seq);
    });
    for (const seq of chunk) inflight.set(seq, run);
    return run;
  }

  return {
    async get(seqs) {
      const wanted = [...new Set(seqs)].sort((a, b) => a - b);
      const missing = wanted.filter((seq) => !have.has(seq) && !inflight.has(seq));
      const pending = new Set<Promise<void>>();
      for (let i = 0; i < missing.length; i += EVENTS_LIST_LIMITS.maxSeqs) pending.add(fetchChunk(missing.slice(i, i + EVENTS_LIST_LIMITS.maxSeqs)));
      for (const seq of wanted) {
        const waiting = inflight.get(seq);
        if (waiting !== undefined) pending.add(waiting);
      }
      await Promise.all(pending);
      return wanted.flatMap((seq) => {
        const event = have.get(seq);
        return event === undefined ? [] : [event];
      });
    },
  };
}
