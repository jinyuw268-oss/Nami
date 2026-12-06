import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CONTRACT_CATALOG, CONTRACT_MODULES, CONTRACT_PROJECTION, CONTRACT_SOURCE, makeContractEnv, MemoryJournal, noted,
  type ContractEnv, type ContractState,
} from '@product/testkit';
import type { JournalStore } from '@product/contracts';
import type { EventEnvelope } from '@product/protocol';
import { JournalWriter, JOURNAL_WRITE_FAILED } from '../src/writer/index.js';
import { gatedStore, rejection, wrapStore } from './writer-support.js';

const open = (env: ContractEnv, store: JournalStore, onWriteFailed?: (error: Error) => void): Promise<JournalWriter<ContractState>> =>
  JournalWriter.open({
    store, clock: env.clock, ids: env.ids, catalog: CONTRACT_CATALOG, modules: CONTRACT_MODULES, projection: CONTRACT_PROJECTION,
    ...(onWriteFailed === undefined ? {} : { onWriteFailed }),
  });

const many = (count: number, from: number) => Array.from({ length: count }, (_, i) => noted(from + i));

test('[I-01] 成组提交：上一组在落盘时到的批次攒成一组交给存储；组里后面的批次按前面批次推算后的状态判 guard', async () => {
  const env = makeContractEnv('direct');
  const gated = gatedStore(new MemoryJournal({ clock: env.clock, ids: env.ids }));
  const writer = await open(env, gated.store);
  const held = gated.hold();
  const a = writer.appendAs(CONTRACT_SOURCE, [noted(1)]);
  await held;
  const b = writer.appendAs(CONTRACT_SOURCE, [noted(2), noted(3)]);
  const c = writer.appendAs(CONTRACT_SOURCE, [noted(4)], { guard: (s) => (s.lastN === 3 ? true : { reject: `lastN 是 ${s.lastN}` }) });
  const d = writer.appendAs(CONTRACT_SOURCE, [noted(5)], { guard: () => ({ reject: '不要' }) });
  gated.release();
  const seqs = (events: EventEnvelope[]) => events.map((e) => e.seq);
  assert.deepEqual([seqs(await a), seqs(await b), seqs(await c)], [[1], [2, 3], [4]]);
  assert.equal((await rejection(d)).reason, 'guard');
  assert.deepEqual(gated.calls, [1, 3]);
  assert.deepEqual(writer.tail().seq, 4);
});

test('[I-01] 成组提交：一组最多 200 条，单批超过 200 条的自成一组', async () => {
  const env = makeContractEnv('direct');
  const gated = gatedStore(new MemoryJournal({ clock: env.clock, ids: env.ids }));
  const writer = await open(env, gated.store);
  const held = gated.hold();
  const first = writer.appendAs(CONTRACT_SOURCE, [noted(0)]);
  await held;
  const rest = [writer.appendAs(CONTRACT_SOURCE, many(100, 1)), writer.appendAs(CONTRACT_SOURCE, many(100, 101)),
    writer.appendAs(CONTRACT_SOURCE, many(100, 201)), writer.appendAs(CONTRACT_SOURCE, many(250, 301))];
  gated.release();
  await Promise.all([first, ...rest]);
  assert.deepEqual(gated.calls, [1, 200, 100, 250]);
  assert.equal(writer.tail().seq, 551);
});

test('提交后通知：每组落盘后按序号同步通知一次，带这一组的事件和推算后的状态；在生产者返回之前；取消后不再通知', async () => {
  const env = makeContractEnv('direct');
  const gated = gatedStore(new MemoryJournal({ clock: env.clock, ids: env.ids }));
  const writer = await open(env, gated.store);
  const seen: { seqs: number[]; lastN: number | null | undefined; tail: number }[] = [];
  const stop = writer.onCommitted((events, state) => seen.push({ seqs: events.map((e) => e.seq), lastN: state?.lastN, tail: writer.tail().seq }));
  const held = gated.hold();
  const a = writer.appendAs(CONTRACT_SOURCE, [noted(1)]);
  await held;
  const b = writer.appendAs(CONTRACT_SOURCE, [noted(2)]);
  const c = writer.appendAs(CONTRACT_SOURCE, [noted(3)]).then((events) => ({ events, notified: seen.length }));
  gated.release();
  await a;
  await b;
  assert.equal((await c).notified, 2);
  assert.deepEqual(seen, [{ seqs: [1], lastN: 1, tail: 1 }, { seqs: [2, 3], lastN: 3, tail: 3 }]);
  stop();
  await writer.appendAs(CONTRACT_SOURCE, [noted(4)]);
  assert.equal(seen.length, 2);
});

test('写入失败即停：这一组与排队的都以 write_failed 拒绝，之后的写入立即拒绝，回调只调一次，末尾不动', async () => {
  const env = makeContractEnv('direct');
  const memory = new MemoryJournal({ clock: env.clock, ids: env.ids });
  let broken = false;
  const store = wrapStore(memory, {
    appendSealed: (events) => (broken ? Promise.reject(new Error('ENOSPC: no space left on device')) : memory.appendSealed(events)),
  });
  const gated = gatedStore(store);
  const failures: Error[] = [];
  const writer = await open(env, gated.store, (e) => failures.push(e));
  await writer.appendAs(CONTRACT_SOURCE, [noted(1)]);
  broken = true;
  const held = gated.hold();
  const failing = [writer.appendAs(CONTRACT_SOURCE, [noted(2)])];
  await held;
  failing.push(writer.appendAs(CONTRACT_SOURCE, [noted(3)]), writer.appendAs(CONTRACT_SOURCE, [noted(4)]));
  gated.release();
  for (const outcome of failing) assert.equal((await rejection(outcome)).reason, 'write_failed');
  broken = false;
  const after = await rejection(writer.appendAs(CONTRACT_SOURCE, [noted(5)]));
  assert.deepEqual([after.reason, failures.length], ['write_failed', 1]);
  assert.match(failures[0]?.message ?? '', /ENOSPC/);
  assert.deepEqual(writer.tail().seq, 1);
  assert.deepEqual((await memory.tail()).seq, 1);
  assert.deepEqual(JOURNAL_WRITE_FAILED, { code: 'journal_write_failed', exitCode: 74 });
});
