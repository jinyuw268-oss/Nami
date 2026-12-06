import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SECRET_PATTERNS } from '@product/protocol';
import { fakeSecret } from '../../src/core/fake-secret.js';

// Prefix open: no whole string of fake keys in the source code (CR-14).
const PREFIX = 'FAKE' + '-';

test('[CR-14] fakeSecret：带假密钥前缀，整串都被 secret-patterns.json 的 fake-secret 一条命中', () => {
  const pattern = SECRET_PATTERNS.find((p) => p.id === 'fake-secret');
  assert.ok(pattern !== undefined);
  const secret = fakeSecret('model-key');
  assert.ok(secret.startsWith(`${PREFIX}model-key-`));
  assert.equal(new RegExp(pattern.regex).exec(secret)?.[0], secret);
});

test('[CR-14] fakeSecret：每次都不同，随机部分 24 位，彼此不互为前缀', () => {
  const secrets = Array.from({ length: 50 }, () => fakeSecret());
  assert.equal(new Set(secrets).size, secrets.length);
  const shape = new RegExp(`^${PREFIX}secret-[A-Za-z0-9]{24}$`);
  for (const secret of secrets) assert.match(secret, shape);
  for (const a of secrets) for (const b of secrets) if (a !== b) assert.ok(!b.startsWith(a));
});

test('[CR-14] fakeSecret：标签里不合规的字符换成下划线，换完仍在命中范围里', () => {
  const secret = fakeSecret('模型 key/1');
  assert.ok(secret.startsWith(`${PREFIX}___key_1-`));
  assert.match(secret, new RegExp(`^${PREFIX}[A-Za-z0-9_-]+$`));
});
