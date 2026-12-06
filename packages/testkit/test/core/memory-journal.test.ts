import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEventCatalog, object, string, type EventDraft } from '@product/protocol';
import { makeContractEnv, type ContractEnv } from '../../src/core/contract.js';
import {
  CONTRACT_CATALOG, CONTRACT_MODULES, CONTRACT_PROJECTION, CONTRACT_SOURCE, journalContract, journalStoreContract, noted, type ContractState,
} from '../../src/core/journal-contract.js';
import { MemoryJournal } from '../../src/core/memory-journal.js';

const make = (env: ContractEnv): MemoryJournal<ContractState> => new MemoryJournal({
  clock: env.clock, ids: env.ids, catalog: CONTRACT_CATALOG, projection: CONTRACT_PROJECTION, source: CONTRACT_SOURCE, modules: CONTRACT_MODULES,
});

journalContract(async (env) => ({ impl: make(env), close: async () => {} }), { label: 'MemoryJournal' });
journalStoreContract(async (env) => ({ impl: { store: make(env), producer: make(env) }, close: async () => {} }), { label: 'MemoryJournal' });

const isRejection = (reason: string) => (error: unknown): boolean =>
  error instanceof Error && error.name === 'JournalAppendError' && 'reason' in error && error.reason === reason;

test('[E-12] MemoryJournal.failNext：下一次 append 以 write_failed 拒绝、什么都不写，再下一次照常', async () => {
  const journal = make(makeContractEnv('direct'));
  journal.failNext(new Error('磁盘满'));
  await assert.rejects(journal.append([noted(1)]), (error: unknown) => isRejection('write_failed')(error) && error instanceof Error && error.message.includes('磁盘满'));
  assert.equal(journal.head(), 0);
  const [ok] = await journal.append([noted(2)]);
  assert.equal(ok?.seq, 1);
});

test('[E-12] MemoryJournal.hold：匹配的那批卡在提交前，别的写入照常提交；release 后按当时的状态再判 guard', async () => {
  const journal = make(makeContractEnv('direct'));
  const reached = journal.hold('contract.noted');
  const held = journal.append([noted(100)], { guard: (state) => (state.lastN === null ? true : { reject: '别的先到了' }) });
  await reached;
  assert.equal(journal.head(), 0);
  await journal.append([noted(5)]);
  assert.equal(journal.head(), 1);
  journal.release();
  await assert.rejects(held, (error: unknown) => isRejection('guard')(error) && error instanceof Error && error.message === '别的先到了');
  assert.equal(journal.head(), 1);
});

test('[E-12] MemoryJournal.hold：release 后前提仍成立的照常提交，序号排在卡住期间写进去的之后', async () => {
  const journal = make(makeContractEnv('direct'));
  const reached = journal.hold((draft: EventDraft) => draft.corr === 'race');
  const held = journal.append([noted(1, { corr: 'race' })]);
  await reached;
  await journal.append([noted(2)]);
  journal.release();
  const [late] = await held;
  assert.equal(late?.seq, 2);
  assert.equal(journal.view().lastN, 1);
});

test('[E-12] MemoryJournal.hold：草稿函数的批次按函数给出的草稿匹配；release 后按那时的序号再调一次（Z-422）', async () => {
  const journal = make(makeContractEnv('direct'));
  const reached = journal.hold((draft: EventDraft) => draft.corr === 'race');
  const given: number[] = [];
  const held = journal.append((firstSeq) => {
    given.push(firstSeq);
    return [noted(firstSeq, { corr: 'race' }), noted(firstSeq, { cause: firstSeq })];
  });
  await reached;
  await journal.append([noted(9)]);
  journal.release();
  assert.deepEqual((await held).map((e) => [e.seq, e.cause, e.data]), [[2, undefined, { n: 2 }], [3, 2, { n: 2 }]]);
  assert.deepEqual(given, [1, 2]);
});

test('[E-12] MemoryJournal：hold 同时只能有一个，没有卡住的也没在等的时候 release 是用错了', () => {
  const journal = make(makeContractEnv('direct'));
  assert.throws(() => journal.release(), /没有/);
  // This time.hold Can't wait for a match. Down there.release Take it back; come back.Promise Don't wait.
  void journal.hold('contract.noted');
  assert.throws(() => journal.hold('contract.noted'), /已经/);
  journal.release();
});

test('[I-19] MemoryJournal.appendAs：第三方来源写的事件，来源性质一律改为 external（01 第 2.2 节第 4 条）', async () => {
  const thirdParty = { plugin: 'com.example.crm' as const, version: '1.2.0' };
  const type = 'ext.com.example.crm.ticket_synced' as const;
  const catalog = createEventCatalog('ext-1', [{
    type, v: 1, owner: '02', producers: ['com.example.crm'], provenance: ['observed', 'external'], scope: [], corr: 'none',
    payload: object({ ticketId: string() }), modelText: [], blobs: 'none', durable: true,
  }]);
  const env = makeContractEnv('direct');
  const journal = new MemoryJournal({ clock: env.clock, ids: env.ids, catalog, projection: CONTRACT_PROJECTION });
  const [event] = await journal.appendAs(thirdParty, [{ type, provenance: 'observed', actor: { kind: 'plugin', pluginId: thirdParty.plugin }, scope: {}, data: { ticketId: 'T-1' } }]);
  assert.equal(event?.provenance, 'external');
  assert.deepEqual(event?.source, thirdParty);
});

test('MemoryJournal：没配推算规则时 view()、snapshot() 是用错了，抛错；清空全部历史还不支持，错误里写明未结条目', async () => {
  const env = makeContractEnv('direct');
  const journal = new MemoryJournal({ clock: env.clock, ids: env.ids, catalog: CONTRACT_CATALOG, source: CONTRACT_SOURCE, modules: CONTRACT_MODULES });
  await journal.append([noted(1)]);
  assert.throws(() => journal.view(), /推算规则/);
  await assert.rejects(journal.snapshot(), /推算规则/);
  await assert.rejects(journal.clearAll({ actor: { kind: 'user' }, confirmedVia: 'terminal' }), /P1-07-1/);
});
