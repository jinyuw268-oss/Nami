import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ModelRequest } from '@product/contracts';
import type { BlobRef } from '@product/protocol';
import { connectionTestRequests, runConnectionTest } from '../src/connection-test.js';

const BLOB: BlobRef = { hash: 'a'.repeat(64), size: 4, mime: 'image/png' };

test('Z-419：连接测试的每次调用都限输出长度（真实接口测试按它估最坏花费），发出的就是 connectionTestRequests 给的', async () => {
  const seen: ModelRequest[] = [];
  await runConnectionTest({
    call: async (req) => {
      seen.push(req);
      return { ok: false, failure: { callId: 'mdl_01JX0000000000000000000000', kind: 'network', stage: 'connect', message: '没连上', retryable: false, attempts: 1 } };
    },
    put: async () => BLOB,
    redact: (text) => text,
  }, { providerId: 'acme', modelId: 'm' }, { kind: 'user' });
  assert.equal(seen.length, 3);
  assert.ok(seen.every((r) => typeof r.maxOutputTokens === 'number' && r.maxOutputTokens > 0), JSON.stringify(seen.map((r) => r.maxOutputTokens)));
  const planned = connectionTestRequests(BLOB);
  assert.deepEqual(seen.map(({ model: _m, meta: _x, ...body }) => body), [planned.stream, planned.tools, planned.images]);
});
