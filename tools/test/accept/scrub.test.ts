import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scrub } from '../../accept/support/scrub.js';

test('[1-11] 报错里的登录码、登录地址、会话令牌、设备令牌都抹掉，别的文字不动', () => {
  const text = `ready http://127.0.0.1:4100/#login=lgc_${'a'.repeat(43)} 会话 ses_${'b-_'.repeat(14)} 设备 dvt_${'c'.repeat(43)} 端口 4100`;
  const cleaned = scrub(text);
  assert.equal(cleaned, 'ready http://127.0.0.1:4100/#login=… 会话 ses_… 设备 dvt_… 端口 4100');
  assert.ok(!/lgc_[A-Za-z0-9]{5}|ses_[A-Za-z0-9]{5}|dvt_[A-Za-z0-9]{5}/.test(cleaned));
});
