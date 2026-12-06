import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { JournalStore } from '@product/contracts';
import type { Projected } from '@product/projection';
import { coreEventCatalog } from '@product/protocol';
import { makeContractEnv, MemoryJournal, type ContractEnv } from '@product/testkit';
import { openBuiltinJournal, type BuiltinJournal } from '../src/read/index.js';
import { hashOf, JOURNAL, purgedDraft, recovered, SERVICE, stopping, TEST_PROJECTION, type TestState } from './read-support.js';

const memoryStore = (env: ContractEnv): MemoryJournal => new MemoryJournal({ clock: env.clock, ids: env.ids });

export const openTest = (env: ContractEnv, store: JournalStore = memoryStore(env)): Promise<BuiltinJournal<Projected<TestState>>> =>
  openBuiltinJournal({ store, clock: env.clock, ids: env.ids, catalog: coreEventCatalog, projection: TEST_PROJECTION, source: JOURNAL, stagingDir: env.tempDir('staging') });

async function collect<T>(items: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of items) out.push(item);
  return out;
}

test('[I-01] view() 是落盘后的实时推算，head() 跟着末尾；append 盖自己的来源，appendAs 盖内核交来的来源', async () => {
  const env = makeContractEnv('direct');
  const journal = await openTest(env);
  assert.equal(journal.view().headSeq, 0);
  const [purged] = await journal.append([purgedDraft(1)]);
  const [rec] = await journal.appendAs(SERVICE, [recovered()]);
  assert.deepEqual([purged?.source, rec?.source], [JOURNAL, SERVICE]);
  assert.equal(journal.head(), 2);
  const view = journal.view();
  assert.equal(view.headSeq, 2);
  assert.deepEqual(view.service, { value: 'recovered', since: rec?.ts, basis: [2] });
  assert.deepEqual(view.purged[hashOf(1)]?.basis, [1]);
  const guarded = journal.appendAs(SERVICE, [stopping()], { guard: (s) => (s.service?.value === 'recovered' ? true : { reject: '还没恢复' }) });
  assert.equal((await guarded)[0]?.seq, 3);
});

test('read 按序号升序分页读，按范围、类型、根任务、条数过滤；get 取指定的几条，没有的跳过', async () => {
  const env = makeContractEnv('direct');
  const journal = await openTest(env);
  const root = env.ids.next('tsk');
  const drafts = Array.from({ length: 1200 }, (_, i) => purgedDraft(i + 1, i === 700 ? { scope: { rootTaskId: root } } : {}));
  await journal.append(drafts.slice(0, 600));
  await journal.append(drafts.slice(600));
  await journal.appendAs(SERVICE, [stopping()]);
  const seqs = async (q: Parameters<typeof journal.read>[0]): Promise<number[]> => (await collect(journal.read(q))).map((e) => e.seq);
  const all = await seqs({});
  assert.equal(all.length, 1201);
  assert.ok(all.every((seq, i) => seq === i + 1));
  assert.deepEqual(await seqs({ afterSeq: 598, untilSeq: 602 }), [599, 600, 601, 602]);
  assert.deepEqual(await seqs({ types: ['service.stopping'] }), [1201]);
  assert.deepEqual(await seqs({ rootTaskId: root }), [701]);
  assert.deepEqual(await seqs({ afterSeq: 1000, limit: 3 }), [1001, 1002, 1003]);
  assert.deepEqual((await journal.get([1201, 3, 3, 5000])).map((e) => e.seq), [3, 1201]);
});
