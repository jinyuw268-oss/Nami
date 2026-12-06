// Read-to-do storage (01 § 6.7)readRange Up to the maximum limit Article: Read, subscribe to the complementary, restart and finish the supplement, use all the snapshots.
import type { JournalStore } from '@product/contracts';
import type { EventEnvelope, Seq } from '@product/protocol';

/** A few pages.*/
export const READ_PAGE = 500;

/** From afterSeq Read to untilSeq (Incl.) Until: Unreconciled serial numbers from storage are storage defects, error is thrown.*/
export async function* readPages(store: JournalStore, afterSeq: Seq, untilSeq: Seq): AsyncGenerator<EventEnvelope> {
  let cursor = afterSeq;
  while (cursor < untilSeq) {
    const page = await store.readRange({ afterSeq: cursor, untilSeq, limit: READ_PAGE });
    if (page.length === 0) throw new Error(`存储在第 ${cursor} 条之后读不出东西，末尾却是第 ${untilSeq} 条`);
    for (const event of page) {
      if (event.seq !== cursor + 1) throw new Error(`存储读出的序号不连续：第 ${cursor} 条之后是第 ${event.seq} 条`);
      cursor = event.seq;
      yield event;
    }
  }
}
