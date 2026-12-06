import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeSecret } from '@product/testkit';
import { SecretMatcher } from '../src/matcher.js';

const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function productToken(prefix: string): string {
  return prefix + Array.from({ length: 43 }, (_, i) => B64URL[(i * 7) % 64]).join('');
}

test('10 4.4 规则 1、2：已保存的值全文匹配；不少于 24 个字符的，任意连续 16 个字符的片段也算命中', () => {
  const key = fakeSecret('model-key');
  assert.ok(key.length >= 24);
  const m = new SecretMatcher([{ slot: 'provider:deepseek', value: key }]);
  assert.deepEqual(m.find(`auth failed: ${key}.`), [{ kind: 'stored', slot: 'provider:deepseek', match: 'full', start: 13, end: 13 + key.length }]);
  const fragment = key.slice(3, 21);
  assert.deepEqual(m.find(`echo ${fragment} !`), [{ kind: 'stored', slot: 'provider:deepseek', match: 'fragment', start: 5, end: 5 + fragment.length }]);
  assert.deepEqual(m.find(`echo ${key.slice(3, 18)} !`), []);
});

test('不足 24 个字符的只认全文；不足 12 个字符的不参与', () => {
  const mid = 'FAKE-mid-0123456789';
  const m = new SecretMatcher([{ slot: 'mcp:a', value: mid }, { slot: 'mcp:b', value: 'FAKE-tiny' }]);
  assert.equal(m.find(`x ${mid} y`).length, 1);
  assert.deepEqual(m.find(mid.slice(0, 16)), []);
  assert.deepEqual(m.find('x FAKE-tiny y'), []);
});

test('secret-patterns.json 的本产品令牌认；PEM 头和假密钥前缀只给 check:secrets，这里不认', () => {
  const m = new SecretMatcher([]);
  assert.deepEqual(m.find(`cookie ${productToken('ses_')}`).map((h) => [h.kind, h.start]), [['product_token', 7]]);
  assert.deepEqual(m.find(`${'-'.repeat(5)}BEGIN PRIVATE KEY${'-'.repeat(5)} ${fakeSecret()}`), []);
});

test('模式表里只认本产品令牌一类：别的种类（PEM 头、假密钥前缀）给 check:secrets，这里忽略', () => {
  const m = new SecretMatcher([], [{ id: 'fake', kind: 'fake_secret', regex: 'FAKE-[A-Za-z0-9_-]+', ref: 'test' }]);
  assert.deepEqual(m.find(`x ${fakeSecret()} y`), []);
  assert.equal(new SecretMatcher([], []).longest, 47);
});

test('10 4.4 规则 3：换成 [已隐去：<密钥位>]、[已隐去：本产品令牌]，长度不保留；命中按位置排好、不重叠', () => {
  const key = fakeSecret('model-key');
  const token = productToken('dvt_');
  const m = new SecretMatcher([{ slot: 'provider:deepseek', value: key }]);
  const { value, hits } = m.redact(`a ${key} b ${token} c ${key.slice(0, 20)}`);
  assert.equal(value, 'a [已隐去：provider:deepseek] b [已隐去：本产品令牌] c [已隐去：provider:deepseek]');
  assert.deepEqual(hits.map((h) => [h.kind, h.match]), [['stored', 'full'], ['product_token', 'full'], ['stored', 'fragment']]);
  assert.deepEqual(m.redact('nothing here'), { value: 'nothing here', hits: [] });
});

test('10 4.4 规则 4：流式时密钥被切在任意两段之间都认得出，放出的部分里没有原值，flush 后全文与一次性替换相同', () => {
  const key = fakeSecret('model-key');
  const m = new SecretMatcher([{ slot: 'provider:deepseek', value: key }]);
  const text = `前面的话 ${key} 中间 ${productToken('lgc_')} 结尾`;
  for (let cut = 1; cut < text.length; cut += 3) {
    const s = m.stream();
    const out = s.push(text.slice(0, cut)) + s.push(text.slice(cut)) + s.flush();
    assert.equal(out, m.redact(text).value, `切在 ${cut}`);
    assert.equal(s.hits.length, 2);
  }
});

test('流式：一个字一个字地推，留住的不超过最长目标减一，结束前不会提前放出可能是密钥开头的部分', () => {
  const key = fakeSecret('model-key');
  const m = new SecretMatcher([{ slot: 'provider:deepseek', value: key }]);
  const s = m.stream();
  let out = '';
  for (const ch of `x${key}y`) {
    out += s.push(ch);
    assert.ok(!out.includes(key.slice(0, 16)));
  }
  out += s.flush();
  assert.equal(out, 'x[已隐去：provider:deepseek]y');
  assert.deepEqual(s.hits.map((h) => [h.start, h.end]), [[1, 1 + key.length]]);
});
