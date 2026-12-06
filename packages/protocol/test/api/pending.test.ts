import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_STREAM_PRIME_BYTES, DEFAULT_STREAM_TRANSPORTS, parseStreamAfter, SSE_FALLBACK, STREAM_LIMITS } from '../../src/index.js';

test('08 第 8.1 节 D-15：after 与 Last-Event-ID 都可省，带了取较大者，都没带算 0；只收非负的十进制整数', () => {
  assert.deepEqual(parseStreamAfter(null, null), { ok: true, value: 0 });
  assert.deepEqual(parseStreamAfter('1841', null), { ok: true, value: 1841 });
  assert.deepEqual(parseStreamAfter(null, '7'), { ok: true, value: 7 });
  assert.deepEqual(parseStreamAfter('3', '9'), { ok: true, value: 9 });
  assert.deepEqual(parseStreamAfter('9', '3'), { ok: true, value: 9 });
  for (const text of ['', '-1', '1.5', '01', '1e3', ' 1', '0x10', '9007199254740993', 'abc']) {
    assert.deepEqual(parseStreamAfter(text, null), { ok: false, issues: [{ path: 'after', message: 'after 应是非负的十进制整数' }] }, text);
    assert.deepEqual(parseStreamAfter('1', text), { ok: false, issues: [{ path: 'Last-Event-ID', message: 'Last-Event-ID 应是非负的十进制整数' }] }, text);
  }
});

test('还没定的推送默认值照 08 现在的写法：传输 [sse, poll]、预热 0；条数上限 3、2、6', () => {
  assert.deepEqual(DEFAULT_STREAM_TRANSPORTS, ['sse', 'poll']);
  assert.equal(DEFAULT_STREAM_PRIME_BYTES, 0);
  assert.deepEqual(STREAM_LIMITS, { perDesktopSession: 3, perDevice: 2, perAddress: 6 });
  assert.deepEqual(SSE_FALLBACK, { helloTimeoutMs: 5000, burstHeartbeats: 3, burstGapMs: 250 });
  assert.ok(Object.isFrozen(DEFAULT_STREAM_TRANSPORTS) && Object.isFrozen(STREAM_LIMITS) && Object.isFrozen(SSE_FALLBACK));
});
