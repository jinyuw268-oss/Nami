import { describe, it, test } from 'node:test';
import assert from 'node:assert/strict';
import { expectFindings } from './helpers.js';

describe('一组', () => {
  it('普通断言', () => { assert.equal(1 + 1, 2); });
  it('名字以 expect 开头的辅助函数也算断言', () => { expectFindings([]); });
});
test('子测试各自有断言', async (t) => {
  await t.test('子测试', () => { assert.ok(Array.isArray([])); });
});
test('t.assert 也算断言', (t) => { t.assert.strictEqual(typeof t.name, 'string'); });
test('异步断言', async () => { await assert.rejects(Promise.reject(new Error('x'))); });
test('路由、相对路径、out/tmp 下的路径都不算', () => {
  const paths = ['/v1/session.exchange', 'out/tmp/run-1', './fixtures/a.json', '/api/stream', '/Volumes/Example/team agent/out/tmp/r/x'];
  assert.equal(paths.length, 5);
});
test('正则的 test 方法不是测试', () => { assert.equal(/a/.test('a'), true); });
