import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeProductToken } from '../src/index.js';

test('fakeProductToken：三种前缀加 43 个 base64url 字符，与 secret-patterns.json 的三条格式一致；依次不同', () => {
  for (const kind of ['ses', 'lgc', 'dvt'] as const) assert.match(fakeProductToken(kind), new RegExp(`^${kind}_[A-Za-z0-9_-]{43}$`));
  assert.match(fakeProductToken(), /^ses_[A-Za-z0-9_-]{43}$/);
  assert.notEqual(fakeProductToken(), fakeProductToken());
});
