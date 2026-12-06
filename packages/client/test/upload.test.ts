// uploadAttachment (08 Section 6.8): Original bytes, X-File-Name I'm gonna have to wait for my own key, 120 seconds.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { signIn, withClient } from './support/harness.js';

const HASH = 'ab'.repeat(32);

test('[08-6.8] uploadAttachment 用 octet-stream 送字节，带文件名和幂等键，交回引用', async () => {
  await withClient(async (harness) => {
    const { api, client } = harness;
    await signIn(harness);
    const asked = api.next('attachment.upload');
    api.on('attachment.upload', () => ({
      status: 201,
      json: {
        attachment: {
          blob: { hash: HASH, size: 12, mime: 'text/plain; charset=utf-8' },
          name: '笔记.txt',
        },
      },
    }));
    const bytes = new TextEncoder().encode('笔记正文');
    const uploaded = await client.uploadAttachment(bytes, '笔记.txt');
    const request = await asked;
    assert.equal(request.method, 'POST');
    assert.equal(request.path, '/api/v1/attachments');
    assert.equal(request.headers['content-type'], 'application/octet-stream');
    assert.equal(request.headers['x-file-name'], encodeURIComponent('笔记.txt'));
    assert.match(request.headers['idempotency-key'] ?? '', /^cmd_/);
    assert.equal(request.body, '笔记正文');
    assert.deepEqual(uploaded, {
      blob: { hash: HASH, size: bytes.length, mime: 'text/plain; charset=utf-8' },
      name: '笔记.txt',
    });
  });
});
