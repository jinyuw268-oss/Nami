// Based on the panel event (Section 9.1): events.list?seqs= up to 200 per item, permanent cache recovered (incident inalterable).
// The same article is taken only once; the serial numbers that are not in the record are not considered to be obtained, and will be asked again next time. Failure is thrown to the caller without half-cut cache.
import { EVENTS_LIST_LIMITS, type EventEnvelope, type EventsPage, type Seq } from '@product/protocol';

export interface EventCache {
  /** Events retrieved from childhood to mass; no skipping.*/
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
