import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import type { SecretRedactor } from '@product/contracts';
import { CONTRACT_MODULES, CONTRACT_SOURCE, makeContractEnv, MemoryJournal, noted, type ContractEnv } from '@product/testkit';
import type { EventDraft, SourceRef } from '@product/protocol';
import { JournalWriter, StoreBlobs } from '../src/writer/index.js';
import { FakeRedactor, SECRET_CATALOG, SLOT, STORED, TOKEN } from './secret-support.js';
import { gatedStore, rejection } from './writer-support.js';

const SELF: SourceRef = { plugin: 'builtin.journal', version: '0.1.0' };

const said = (text: string, extra: Partial<EventDraft> = {}): EventDraft => ({
  type: 'contract.said', provenance: 'observed', actor: { kind: 'system', module: 'test' }, scope: {}, data: { text }, ...extra,
});

function setup(env: ContractEnv, redactor: () => SecretRedactor | undefined): { store: MemoryJournal<unknown>; open(): Promise<JournalWriter> } {
  const store = new MemoryJournal<unknown>({ clock: env.clock, ids: env.ids });
  return {
    store,
    open: () => JournalWriter.open({ store, clock: env.clock, ids: env.ids, catalog: SECRET_CATALOG, modules: CONTRACT_MODULES, redactor, self: SELF }),
  };
}

test('[ST-1.3] 写入前的密钥检查：事件数据里有已保存的密钥就整批拒绝（secret），另写一条不含值的 secret.leak_blocked', async () => {
  const env = makeContractEnv('direct');
  const redactor = new FakeRedactor();
  const { store, open } = setup(env, () => redactor);
  const writer = await open();
  const error = await rejection(writer.appendAs(CONTRACT_SOURCE, [noted(1), said(`前缀 ${STORED} 后缀`)]));
  assert.deepEqual([error.name, error.reason], ['JournalAppendError', 'secret']);
  assert.ok(!error.message.includes(STORED), '错误消息不得复述密钥');
  const events = await store.readRange({ afterSeq: 0, limit: 10 });
  assert.deepEqual(events.map((e) => [e.seq, e.type]), [[1, 'secret.leak_blocked']]);
  const [leak] = events;
  assert.deepEqual(leak?.source, SELF);
  assert.deepEqual(leak?.actor, { kind: 'system', module: 'journal' });
  assert.deepEqual(leak?.data, {
    outlet: 'journal', kind: 'stored', slot: SLOT, producer: 'orchestrator', eventType: 'contract.said', fieldPath: 'data.text', count: 1, firstAt: env.clock.now(),
  });
  assert.ok(!JSON.stringify(events).includes(STORED), '记录里不得出现密钥');
  const [next] = await writer.appendAs(CONTRACT_SOURCE, [noted(2)]);
  assert.equal(next?.seq, 2);
  assert.ok(redactor.outlets.every((outlet) => outlet === 'journal'));
});

test('[I-01] 草稿函数（Z-422）：同一组里前一批因密钥被拒、多写一条 secret.leak_blocked，后一批的函数拿到的 firstSeq 仍是实际序号', async () => {
  const env = makeContractEnv('direct');
  const redactor = new FakeRedactor();
  const gated = gatedStore(new MemoryJournal<unknown>({ clock: env.clock, ids: env.ids }));
  const writer = await JournalWriter.open({ store: gated.store, clock: env.clock, ids: env.ids, catalog: SECRET_CATALOG, modules: CONTRACT_MODULES, redactor: () => redactor, self: SELF });
  const held = gated.hold();
  const first = writer.appendAs(CONTRACT_SOURCE, [noted(1)]);
  await held;
  const leaked = writer.appendAs(CONTRACT_SOURCE, [noted(2), said(`前缀 ${STORED}`)]);
  const invalid = writer.appendAs(CONTRACT_SOURCE, [{ ...noted(0), data: { n: 'x' } }]);
  const given: number[] = [];
  const linked = writer.appendAs(CONTRACT_SOURCE, (firstSeq) => {
    given.push(firstSeq);
    return [noted(firstSeq), noted(firstSeq, { cause: firstSeq })];
  });
  const secretInFn = writer.appendAs(CONTRACT_SOURCE, (firstSeq) => [noted(firstSeq), said(STORED)]);
  const after = writer.appendAs(CONTRACT_SOURCE, (firstSeq) => [noted(firstSeq)]);
  gated.release();
  await first;
  assert.deepEqual([(await rejection(leaked)).reason, (await rejection(invalid)).reason, (await rejection(secretInFn)).reason], ['secret', 'invalid', 'secret']);
  assert.deepEqual(given, [3]);
  assert.deepEqual((await linked).map((e) => [e.seq, e.cause, e.data]), [[3, undefined, { n: 3 }], [4, 3, { n: 3 }]]);
  assert.deepEqual((await after).map((e) => [e.seq, e.data]), [[6, { n: 6 }]]);
  const events = await gated.store.readRange({ afterSeq: 0, limit: 10 });
  assert.deepEqual(events.map((e) => e.type), ['contract.noted', 'secret.leak_blocked', 'contract.noted', 'contract.noted', 'secret.leak_blocked', 'contract.noted']);
  assert.deepEqual(gated.calls, [1, 5]);
});

test('[ST-1.3] 本产品令牌替换后写入，哈希按替换后的数据算；键名里的也查', async () => {
  const env = makeContractEnv('direct');
  const { store, open } = setup(env, () => new FakeRedactor());
  const writer = await open();
  const [event] = await writer.appendAs(CONTRACT_SOURCE, [said(`令牌 ${TOKEN} 在这`)]);
  assert.deepEqual(event?.data, { text: '令牌 [已隐去：本产品令牌] 在这' });
  assert.deepEqual(await store.readRange({ afterSeq: 0, limit: 10 }), [event]);
  const keyed = await rejection(writer.appendAs(CONTRACT_SOURCE, [{ ...said('x'), data: { text: 'x', extra: { [STORED]: 1 } } }]));
  assert.equal(keyed.reason, 'secret');
  const leak = (await store.readRange({ afterSeq: 1, limit: 10 }))[0];
  assert.equal(leak?.type, 'secret.leak_blocked');
  assert.equal((leak?.data as { fieldPath?: string }).fieldPath, 'data.extra');
  assert.ok(!JSON.stringify(leak).includes(STORED), 'fieldPath 不得带出键名里的密钥');
});

test('[ST-1.3] 密钥检查没就绪时不受理写入（01 第 6.5 节第 5 步末），就绪后照常', async () => {
  const env = makeContractEnv('direct');
  let ready: SecretRedactor | undefined;
  const { open } = setup(env, () => ready);
  const writer = await open();
  const early = await rejection(writer.appendAs(CONTRACT_SOURCE, [noted(1)]));
  assert.equal(early.reason, 'secret');
  ready = new FakeRedactor();
  const [event] = await writer.appendAs(CONTRACT_SOURCE, [noted(2)]);
  assert.equal(event?.seq, 1);
});

test('[ST-1.3] 文字类大块内容过 blob 出口：put 和暂存提交都替换，摘要按替换后的算；二进制和文件备份原样存', async () => {
  const env = makeContractEnv('direct');
  const redactor = new FakeRedactor();
  const store = new MemoryJournal<unknown>({ clock: env.clock, ids: env.ids });
  const blobs = new StoreBlobs(store, { stagingDir: env.tempDir('secret-blobs'), chunkBytes: 4, redactor: () => redactor });
  const text = `工具结果 ${STORED} 和 ${TOKEN}`;
  const clean = new TextEncoder().encode(`工具结果 [已隐去：${SLOT}] 和 [已隐去：本产品令牌]`);
  const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
  const encoded = new TextEncoder().encode(text);
  const ref = await blobs.put((async function* parts() {
    yield encoded.subarray(0, 7);
    yield encoded.subarray(7);
  })(), 'text/plain; charset=utf-8');
  assert.deepEqual(ref, { hash: sha(clean), size: clean.length, mime: 'text/plain; charset=utf-8' });
  const staged = await blobs.stage();
  await writeFile(staged.path, JSON.stringify({ text }));
  const json = await staged.commit('application/json');
  assert.equal(json.hash, sha(new TextEncoder().encode(JSON.stringify({ text: `工具结果 [已隐去：${SLOT}] 和 [已隐去：本产品令牌]` }))));
  const backup = await blobs.put(encoded, 'application/octet-stream');
  assert.equal(backup.hash, sha(encoded));
  assert.ok(redactor.outlets.every((outlet) => outlet === 'blob'));
  assert.equal(redactor.outlets.length, 2);
});

test('[ST-1.3] 密钥库解不开时（只按模式脱敏，Z-386）照常写入：已保存的密钥认不出就照写，本产品令牌照样替换，不拒写、不抛错', async () => {
  const env = makeContractEnv('direct');
  const redactor = new FakeRedactor({ patternsOnly: true });
  const { store, open } = setup(env, () => redactor);
  const writer = await open();
  const [event] = await writer.appendAs(CONTRACT_SOURCE, [said(`${STORED} 和 ${TOKEN}`)]);
  assert.deepEqual(event?.data, { text: `${STORED} 和 [已隐去：本产品令牌]` });
  assert.deepEqual((await store.readRange({ afterSeq: 0, limit: 10 })).map((e) => e.type), ['contract.said']);
  const blobs = new StoreBlobs(store, { stagingDir: env.tempDir('unlocked-blobs'), redactor: () => redactor });
  const ref = await blobs.put(new TextEncoder().encode(`结果 ${TOKEN}`), 'text/plain');
  assert.equal(ref.size, new TextEncoder().encode('结果 [已隐去：本产品令牌]').length);
});
