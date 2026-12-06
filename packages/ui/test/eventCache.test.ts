import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventEnvelope, EventsPage, Seq } from '@product/protocol';
import { createEventCache } from '../src/store/eventCache.js';

// Section 9.1: Take-off of events events.list?seqs= up to 200 per round, permanent cache recovered; the same article is requested at the same time, only once.

const event = (seq: Seq): EventEnvelope => ({ seq } as EventEnvelope);

function fake() {
  const calls: Seq[][] = [];
  const fetchPage = (seqs: Seq[]): Promise<EventsPage> => {
    calls.push(seqs);
    return Promise.resolve({ events: seqs.filter((s) => s !== 999).map(event), headSeq: 2000 });
  };
  return { calls, cache: createEventCache(fetchPage) };
}

test('[E-01] 取到的按序号从小到大交回；重复的序号只取一次', async () => {
  const { cache, calls } = fake();
  const got = await cache.get([5, 3, 5, 4]);
  assert.deepEqual(got.map((e) => e.seq), [3, 4, 5]);
  assert.deepEqual(calls, [[3, 4, 5]]);
});

test('[E-01] 取回的永久缓存：再要同样的序号不再发请求，只补没取过的', async () => {
  const { cache, calls } = fake();
  await cache.get([1, 2]);
  await cache.get([2, 3]);
  assert.deepEqual(calls, [[1, 2], [3]]);
  await cache.get([1, 2, 3]);
  assert.equal(calls.length, 2);
});

test('[E-01] 每次至多 200 条：450 条分成 200、200、50 三次', async () => {
  const { cache, calls } = fake();
  const seqs = Array.from({ length: 450 }, (_, i) => i + 1);
  const got = await cache.get(seqs);
  assert.equal(got.length, 450);
  assert.deepEqual(calls.map((c) => c.length), [200, 200, 50]);
});

test('[E-01] 同时来的两个请求要同一条：只发一次', async () => {
  const { cache, calls } = fake();
  const [a, b] = await Promise.all([cache.get([7, 8]), cache.get([8, 9])]);
  assert.deepEqual(a.map((e) => e.seq), [7, 8]);
  assert.deepEqual(b.map((e) => e.seq), [8, 9]);
  assert.deepEqual(calls.flat().sort(), [7, 8, 9], '每个序号只出现在一次请求里');
});

test('[E-01] 记录里没有的序号（被清理）：不出现在结果里，也不当成取到了；下次还会再问', async () => {
  const { cache, calls } = fake();
  assert.deepEqual((await cache.get([998, 999])).map((e) => e.seq), [998]);
  await cache.get([999]);
  assert.equal(calls.length, 2);
});

test('[E-01] 取失败：错误抛给调用方，不留半截缓存；重试能成功', async () => {
  let fail = true;
  const cache = createEventCache((seqs) => {
    if (fail) return Promise.reject(new Error('断了'));
    return Promise.resolve({ events: seqs.map(event), headSeq: 10 });
  });
  await assert.rejects(cache.get([1]), /断了/);
  fail = false;
  assert.deepEqual((await cache.get([1])).map((e) => e.seq), [1]);
});
