// 按页读存储（01 第 6.7 节 readRange 每次最多 limit 条）：读、订阅的补发、重启补齐、快照都用它。
import type { JournalStore } from '@product/contracts';
import type { EventEnvelope, Seq } from '@product/protocol';

/** 每页几条。 */
export const READ_PAGE = 500;

/** 从 afterSeq 之后按页读到 untilSeq（含）为止；存储读出的序号不连续是存储的缺陷，抛错。 */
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
