// Check the fact base on startup (01 Section 9.1 step 1, Section 6.3): read-only open, all three triggers are, finally, 1,000 Hash links. Either does not pass, and then
// Refuse to start, and the problem is referred to the caller to tell you that there is no repair, assembly drifting (02 Section 7.4) to the core. Full verification.replay-check It's...I-01.
// Caller (%1)B2- The start process. - Use it first.SqliteJournalStore.open Build the facts and then change here.
import type { Seq } from '@product/protocol';
import { verifyChain } from '../chain.js';
import { openFactsReader, type FactsReader } from '../store/reader.js';

export const STARTUP_CHECK_WINDOW = 1000;
const BATCH = 500;

export type StartupCheck = { ok: true; tail: { seq: Seq; hash: string } } | { ok: false; problems: string[] };

function checkWindow(reader: FactsReader, tail: Seq, window: number): string | undefined {
  const from = Math.max(0, tail - window);
  let start = { seq: 0, hash: '' };
  if (from > 0) {
    const before = reader.read({ afterSeq: from - 1, limit: 1 })[0];
    if (before === undefined || before.seq !== from) return `找不到第 ${from} 条，哈希链核不了`;
    if (!before.event.ok) return `第 ${from} 条还原不成信封`;
    start = { seq: from, hash: before.event.value.hash };
  }
  for (let batch = reader.read({ afterSeq: start.seq, limit: BATCH }); batch.length > 0; batch = reader.read({ afterSeq: start.seq, limit: BATCH })) {
    const events = [];
    for (const row of batch) {
      if (!row.event.ok) return `第 ${row.seq} 条还原不成信封`;
      events.push(row.event.value);
    }
    const chain = verifyChain(events, start);
    if (!chain.ok) return `第 ${chain.seq} 条${chain.reason}`;
    start = chain.tail;
  }
  return start.seq === tail ? undefined : `读到第 ${start.seq} 条就断了，末尾是第 ${tail} 条`;
}

export function checkFactsAtStartup(dataDir: string, opts: { window?: number } = {}): StartupCheck {
  let reader: FactsReader;
  try {
    reader = openFactsReader(dataDir);
  } catch (error) {
    // Expected failure: no factual documents. Caller reported, not as a procedural error.
    if (!(error instanceof Error)) throw error;
    return { ok: false, problems: [error.message] };
  }
  try {
    const problems = reader.missingTriggers().map((missing) => `${missing.segment} 缺触发器：${missing.triggers.join('、')}`);
    const tail = reader.tail();
    const broken = checkWindow(reader, tail.seq, opts.window ?? STARTUP_CHECK_WINDOW);
    if (broken !== undefined) problems.push(`哈希链（最后 ${opts.window ?? STARTUP_CHECK_WINDOW} 条）：${broken}`);
    return problems.length > 0 ? { ok: false, problems } : { ok: true, tail: { seq: tail.seq, hash: tail.hash ?? '' } };
  } finally {
    reader.close();
  }
}
