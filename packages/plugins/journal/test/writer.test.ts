import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chainHash, CONTRACT_CATALOG, CONTRACT_MODULES, CONTRACT_PROJECTION, CONTRACT_SOURCE, makeContractEnv, MemoryJournal, noted,
  type ContractEnv, type ContractState,
} from '@product/testkit';
import { createEventCatalog, object, string, type EventCatalog, type EventTypeSpec } from '@product/protocol';
import { JournalWriter } from '../src/writer/index.js';
import { rejection, wrapStore } from './writer-support.js';

const memoryStore = (env: ContractEnv): MemoryJournal<ContractState> => new MemoryJournal({ clock: env.clock, ids: env.ids });

const open = (env: ContractEnv, store = memoryStore(env), catalog: EventCatalog = CONTRACT_CATALOG): Promise<JournalWriter<ContractState>> =>
  JournalWriter.open({ store, clock: env.clock, ids: env.ids, catalog, modules: CONTRACT_MODULES, projection: CONTRACT_PROJECTION });

test('[I-01] 盖章：序号从 1 起连续、evt_ 标识、ts 取当前时钟、source 与目录版本；哈希链从空串接起，存储的末尾跟着走', async () => {
  const env = makeContractEnv('direct');
  const store = memoryStore(env);
  const writer = await open(env, store);
  const first = await writer.appendAs(CONTRACT_SOURCE, [noted(1), noted(2)]);
  const second = await writer.appendAs(CONTRACT_SOURCE, [noted(3)]);
  const events = [...first, ...second];
  assert.deepEqual(events.map((e) => e.seq), [1, 2, 3]);
  let prev = '';
  for (const event of events) {
    assert.match(event.id, /^evt_[0-9A-HJKMNP-TV-Z]{26}$/);
    assert.equal(event.ts, env.clock.now());
    assert.deepEqual(event.source, CONTRACT_SOURCE);
    assert.equal(event.v, 1);
    assert.equal(event.hash, chainHash(prev, event));
    prev = event.hash;
  }
  assert.deepEqual(await store.tail(), { seq: 3, hash: prev });
  assert.deepEqual(writer.tail(), { seq: 3, hash: prev });
  assert.deepEqual(await store.readRange({ afterSeq: 0, limit: 10 }), events);
});

test('[I-21] 时钟回拨时 ts 停在上一条的值，不倒退', async () => {
  const env = makeContractEnv('direct');
  const writer = await open(env);
  const [a] = await writer.appendAs(CONTRACT_SOURCE, [noted(1)]);
  env.clock.jump(-60_000);
  const [b] = await writer.appendAs(CONTRACT_SOURCE, [noted(2)]);
  assert.equal(b?.ts, a?.ts);
});

test('[I-02] [I-03] 一批里有一条不合格就整批拒绝（invalid），不占序号；后面的批次照常', async () => {
  const env = makeContractEnv('direct');
  const writer = await open(env);
  await writer.appendAs(CONTRACT_SOURCE, [noted(1)]);
  const bad = await rejection(writer.appendAs(CONTRACT_SOURCE, [noted(2), { ...noted(3), data: { n: 'x' } }]));
  assert.deepEqual([bad.name, bad.reason], ['JournalAppendError', 'invalid']);
  assert.equal((await rejection(writer.appendAs(CONTRACT_SOURCE, [{ ...noted(4), type: 'contract.unknown' }]))).reason, 'invalid');
  assert.equal((await rejection(writer.appendAs(CONTRACT_SOURCE, [noted(5, { cause: 2 })]))).reason, 'invalid');
  assert.equal((await rejection(writer.appendAs({ plugin: 'builtin.gateway', version: '0.1.0' }, [noted(6)]))).reason, 'invalid');
  const [next] = await writer.appendAs(CONTRACT_SOURCE, [noted(7, { cause: 1 })]);
  assert.equal(next?.seq, 2);
});

test('[I-02] 第三方来源的来源性质改成 external，产生模块取插件标识', async () => {
  const env = makeContractEnv('direct');
  const spec: EventTypeSpec = {
    type: 'ext.com.acme.notes.noted', v: 1, owner: '01', producers: ['com.acme.notes'], provenance: ['external'], scope: [], corr: 'optional',
    payload: object({ note: string() }), modelText: [], blobs: 'none', durable: true,
  };
  const writer = await open(env, memoryStore(env), createEventCatalog('ext-1', [spec]));
  const draft = { type: 'ext.com.acme.notes.noted' as const, provenance: 'observed' as const, actor: { kind: 'system' as const, module: 'x' }, scope: {}, data: { note: 'a' } };
  const [event] = await writer.appendAs({ plugin: 'com.acme.notes', version: '1.0.0' }, [draft]);
  assert.equal(event?.provenance, 'external');
});

test('guard 按最新状态同步判断，不满足就整批放弃（guard），原因带回来', async () => {
  const env = makeContractEnv('direct');
  const writer = await open(env);
  await writer.appendAs(CONTRACT_SOURCE, [noted(7)]);
  const error = await rejection(writer.appendAs(CONTRACT_SOURCE, [noted(8)], { guard: (s) => (s.lastN === 1 ? true : { reject: '前提不成立' }) }));
  assert.deepEqual([error.reason, error.message], ['guard', '前提不成立']);
  const [ok] = await writer.appendAs(CONTRACT_SOURCE, [noted(9)], { guard: (s) => (s.lastN === 7 ? true : { reject: '不该到这里' }) });
  assert.equal(ok?.seq, 2);
  assert.equal(writer.state()?.lastN, 9);
});

test('[I-18] 引用的大块内容要在存储里；不在就整批拒绝（invalid）', async () => {
  const env = makeContractEnv('direct');
  const store = memoryStore(env);
  const writer = await open(env, store);
  const { uploadId } = await store.blobBegin('text/plain');
  await store.blobChunk(uploadId, Buffer.from('笔记').toString('base64'));
  const ref = await store.blobCommit(uploadId);
  const blobbed = (blobs: typeof ref[]) => ({ ...noted(0), type: 'contract.blobbed' as const, data: { note: 'x' }, blobs });
  const [event] = await writer.appendAs(CONTRACT_SOURCE, [blobbed([ref])]);
  assert.deepEqual(event?.blobs, [ref]);
  const missing = await rejection(writer.appendAs(CONTRACT_SOURCE, [blobbed([{ ...ref, hash: 'f'.repeat(64) }])]));
  assert.equal(missing.reason, 'invalid');
});

test('[I-01] 打开已有记录：接着末尾编号、接上哈希；末尾对不上就拒绝启动；有推算却没给状态是程序错误', async () => {
  const env = makeContractEnv('direct');
  const store = memoryStore(env);
  const first = await open(env, store);
  const [a] = await first.appendAs(CONTRACT_SOURCE, [noted(1)]);
  const again = await JournalWriter.open({ store, clock: env.clock, ids: env.ids, catalog: CONTRACT_CATALOG, modules: CONTRACT_MODULES });
  const [b] = await again.appendAs(CONTRACT_SOURCE, [noted(2)]);
  assert.ok(a !== undefined && b !== undefined);
  assert.equal(b.seq, 2);
  assert.equal(b.hash, chainHash(a.hash, b));
  await assert.rejects(open(env, store), /推算状态/);
  const lying = wrapStore(store, { tail: async () => ({ seq: 2, hash: '0'.repeat(64) }) });
  await assert.rejects(JournalWriter.open({ store: lying, clock: env.clock, ids: env.ids, catalog: CONTRACT_CATALOG }), /末尾/);
});
