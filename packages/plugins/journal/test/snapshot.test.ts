import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { JournalStore } from '@product/contracts';
import type { Projected } from '@product/projection';
import { coreEventCatalog } from '@product/protocol';
import {
  CONTRACT_CATALOG, CONTRACT_MODULES, CONTRACT_PROJECTION, CONTRACT_SOURCE, journalContract, makeContractEnv, MemoryJournal, type ContractEnv,
} from '@product/testkit';
import { DerivedStore } from '../src/derived/index.js';
import { openBuiltinJournal, type BuiltinJournal } from '../src/read/index.js';
import { SqliteJournalStore } from '../src/store/index.js';
import { hashOf, JOURNAL, purgedDraft, recovered, SERVICE, TEST_PROJECTION, testStateSchema, type TestState } from './read-support.js';
import { wrapStore } from './writer-support.js';

for (const kind of ['memory', 'sqlite'] as const) {
  journalContract(async (env) => {
    const sqlite = kind === 'sqlite' ? SqliteJournalStore.open(env.tempDir('contract-sqlite')) : undefined;
    const store: JournalStore = sqlite ?? new MemoryJournal({ clock: env.clock, ids: env.ids });
    const journal = await openBuiltinJournal({
      store, clock: env.clock, ids: env.ids, catalog: CONTRACT_CATALOG, modules: CONTRACT_MODULES, projection: CONTRACT_PROJECTION,
      source: CONTRACT_SOURCE, stagingDir: env.tempDir('contract-staging'),
    });
    return { impl: journal, close: async () => sqlite?.close() };
  }, { label: `openBuiltinJournal · ${kind === 'memory' ? 'MemoryJournal' : 'SqliteJournalStore'} 存储` });
}

type Opened = { journal: BuiltinJournal<Projected<TestState>>; reads: number[]; close(): void };

async function openOnDisk(env: ContractEnv, dir: string, snapshotEvery = 10): Promise<Opened> {
  const sqlite = SqliteJournalStore.open(dir);
  const derived = DerivedStore.open(dir);
  const reads: number[] = [];
  const store = wrapStore(sqlite, { readRange: async (q) => {
    const page = await sqlite.readRange(q);
    reads.push(...page.map((e) => e.seq));
    return page;
  } });
  const journal = await openBuiltinJournal({
    store, clock: env.clock, ids: env.ids, catalog: coreEventCatalog, projection: TEST_PROJECTION, source: JOURNAL, stagingDir: env.tempDir('staging'),
    snapshots: { cache: derived, schema: testStateSchema }, snapshotEvery,
  });
  return { journal, reads, close: () => {
    derived.close();
    sqlite.close();
  } };
}

test('snapshot(at) 给出那个序号时的状态；不给 at 就是 view()；序号超出范围是程序错误', async () => {
  const env = makeContractEnv('direct');
  const { journal, close } = await openOnDisk(env, env.tempDir('snapshot-at'), 1000);
  try {
    await journal.append([purgedDraft(1), purgedDraft(2)]);
    await journal.appendAs(SERVICE, [recovered()]);
    const at2 = await journal.snapshot(2);
    assert.equal(at2.atSeq, 2);
    assert.equal(at2.projectionVersion, TEST_PROJECTION.projectionVersion);
    const state = testStateSchema.check(at2.state);
    assert.ok(state.ok);
    assert.deepEqual([state.value.service, Object.keys(state.value.purged).sort()], [null, [hashOf(1), hashOf(2)]]);
    assert.deepEqual(await journal.snapshot(), { atSeq: 3, projectionVersion: TEST_PROJECTION.projectionVersion, state: journal.view() });
    assert.equal((await journal.snapshot(0)).atSeq, 0);
    await assert.rejects(journal.snapshot(4), RangeError);
  } finally {
    close();
  }
});

test('[I-01] 重启补齐：从 derived.db 里同版本的最新快照接着推算，只读快照之后的事件，推出的状态与重启前相同', async () => {
  const env = makeContractEnv('direct');
  const dir = env.tempDir('restart');
  const first = await openOnDisk(env, dir);
  for (let i = 1; i <= 25; i += 1) await first.journal.append([purgedDraft(i)]);
  const before = first.journal.view();
  first.close();
  const again = await openOnDisk(env, dir);
  try {
    assert.deepEqual(again.journal.view(), before);
    assert.deepEqual(again.reads.filter((seq) => seq !== 25), [21, 22, 23, 24]);
    const [next] = await again.journal.append([purgedDraft(26)]);
    assert.equal(next?.seq, 26);
  } finally {
    again.close();
  }
});

test('重启补齐：快照版本不同或状态还原不了就不用它，从头推算', async () => {
  const env = makeContractEnv('direct');
  const dir = env.tempDir('restart-stale');
  const first = await openOnDisk(env, dir, 1000);
  await first.journal.append([purgedDraft(1), purgedDraft(2), purgedDraft(3)]);
  const before = first.journal.view();
  first.close();
  const derived = DerivedStore.open(dir);
  derived.saveSnapshot({ atSeq: 2, projectionVersion: 'old@1', state: {} });
  derived.saveSnapshot({ atSeq: 3, projectionVersion: TEST_PROJECTION.projectionVersion, state: { broken: true } });
  derived.close();
  const again = await openOnDisk(env, dir, 1000);
  try {
    assert.deepEqual(again.journal.view(), before);
    assert.deepEqual(again.reads.filter((seq) => seq !== 3), [1, 2]);
  } finally {
    again.close();
  }
});
