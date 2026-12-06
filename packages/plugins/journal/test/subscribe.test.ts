import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Projected } from '@product/projection';
import { coreEventCatalog, type EventEnvelope } from '@product/protocol';
import { makeContractEnv, MemoryJournal, type ContractEnv } from '@product/testkit';
import { openBuiltinJournal, type BuiltinJournal } from '../src/read/index.js';
import { JOURNAL, purgedDraft, TEST_PROJECTION, type TestState } from './read-support.js';

const open = (env: ContractEnv, store: MemoryJournal, recentLimit?: number): Promise<BuiltinJournal<Projected<TestState>>> => openBuiltinJournal({
  store, clock: env.clock, ids: env.ids, catalog: coreEventCatalog, projection: TEST_PROJECTION, source: JOURNAL, stagingDir: env.tempDir('staging'),
  ...(recentLimit === undefined ? {} : { recentLimit }),
});

const drafts = (from: number, count: number) => Array.from({ length: count }, (_, i) => purgedDraft(from + i));

/** Copy that.untilSeq Done by the article.*/
function collector(untilSeq: number): { seen: number[]; done: Promise<void>; sink(e: EventEnvelope): void } {
  const seen: number[] = [];
  let finish = (): void => undefined;
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  return { seen, done, sink: (e) => {
    seen.push(e.seq);
    if (e.seq === untilSeq) finish();
  } };
}

test('subscribe：先从内存补发断点之后的、再推新的，按序号不重复；推送时已落盘；取消后不再推', async () => {
  const env = makeContractEnv('direct');
  const store = new MemoryJournal({ clock: env.clock, ids: env.ids });
  const journal = await open(env, store);
  await journal.append(drafts(1, 2));
  const got = collector(4);
  const stop = journal.subscribe(1, (e) => {
    assert.ok(journal.head() >= e.seq);
    got.sink(e);
  });
  await journal.append(drafts(3, 1));
  await journal.append(drafts(4, 1));
  await got.done;
  assert.deepEqual(got.seen, [2, 3, 4]);
  assert.equal((await store.tail()).seq, 4);
  stop();
  await journal.append(drafts(5, 1));
  assert.deepEqual(got.seen, [2, 3, 4]);
});

test('subscribe：断点早于内存里留的那段，从存储按页补发；补发中途又有提交，照样连续不重复', async () => {
  const env = makeContractEnv('direct');
  const store = new MemoryJournal({ clock: env.clock, ids: env.ids });
  const journal = await open(env, store, 5);
  await journal.append(drafts(1, 1200));
  const got = collector(1230);
  journal.subscribe(2, got.sink);
  const writes = Array.from({ length: 30 }, (_, i) => journal.append(drafts(1201 + i, 1)));
  await Promise.all(writes);
  await got.done;
  assert.deepEqual(got.seen, Array.from({ length: 1228 }, (_, i) => i + 3));
});

test('subscribe：重启后从存储补发全部，再接着推新的', async () => {
  const env = makeContractEnv('direct');
  const store = new MemoryJournal({ clock: env.clock, ids: env.ids });
  await (await open(env, store)).append(drafts(1, 3));
  const again = await open(env, store);
  const got = collector(4);
  again.subscribe(0, got.sink);
  await again.append(drafts(4, 1));
  await got.done;
  assert.deepEqual(got.seen, [1, 2, 3, 4]);
});
