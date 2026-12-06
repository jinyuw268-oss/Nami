import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeSseFrame, encodeSsePrime, encodeSseRetry, SSE_RETRY_MS, type EventEnvelope } from '../../src/index.js';

const envelope: EventEnvelope = {
  seq: 1841, id: 'evt_01ARYZ6S41TSV4RRFFQ69G5FAV', ts: 1790000000500, type: 'approval.requested', v: 1, provenance: 'observed',
  source: { plugin: 'builtin.policy', version: '0.1.0' }, actor: { kind: 'system', module: 'policy' }, scope: {},
  data: { note: '第一行\n第二行' }, hash: '0123456789abcdef'.repeat(4),
};

test('SSE 编码与 08 第 8.2 节的例子逐字相同：event 行是帧的种类，data 是整帧的 JSON', () => {
  assert.equal(SSE_RETRY_MS, 2000);
  assert.equal(encodeSseRetry(), 'retry: 2000\n\n');
  assert.equal(encodeSseFrame({ kind: 'caught_up', seq: 1841 }), 'event: caught_up\ndata: {"kind":"caught_up","seq":1841}\n\n');
  assert.equal(
    encodeSseFrame({ kind: 'heartbeat', serverTime: 1790000001000, headSeq: 1841 }),
    'event: heartbeat\ndata: {"kind":"heartbeat","serverTime":1790000001000,"headSeq":1841}\n\n',
  );
});

test('只有 event 帧带 id（值是事件序号），data 只占一行，数据里的换行写成转义', () => {
  const text = encodeSseFrame({ kind: 'event', event: envelope });
  const lines = text.split('\n');
  assert.equal(lines[0], 'id: 1841');
  assert.equal(lines[1], 'event: event');
  assert.equal(lines[2], `data: ${JSON.stringify({ kind: 'event', event: envelope })}`);
  assert.deepEqual(lines.slice(3), ['', '']);
  assert.ok(!encodeSseFrame({ kind: 'resync', reason: 'too_far_behind' }).includes('id:'));
});

test('预热（08 第 8.6 节）：注释行连同换行正好 N 个字节，0 就是什么都不写', () => {
  const utf8 = new TextEncoder();
  for (const bytes of [1, 2, 3, 63, 64, 65, 100, 2048, 4096]) {
    const prime = encodeSsePrime(bytes);
    assert.equal(utf8.encode(prime).length, bytes, `${bytes}`);
    assert.ok(prime.endsWith('\n'));
    assert.ok(prime.split('\n').every((line) => line === '' || line.startsWith(':')), `${bytes}`);
  }
  assert.equal(encodeSsePrime(0), '');
  assert.throws(() => encodeSsePrime(-1), /非负整数/);
  assert.throws(() => encodeSsePrime(1.5), /非负整数/);
});
