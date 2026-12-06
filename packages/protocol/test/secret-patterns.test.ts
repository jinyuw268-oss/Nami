import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeId, NODE_REQUIRED_ARGS, SECRET_PATTERNS, secretPatternFile, type SecretPattern } from '../src/index.js';

// The example is all spelled while running and no key-like fonts appear in the source code (CR-14).
const BODY = `${'A1b2_-'.repeat(7)}Z`;
const PEM = ['-----BEGIN', 'OPENSSH', 'PRIVATE', 'KEY-----'].join(' ');

function pattern(id: string): SecretPattern {
  const found = SECRET_PATTERNS.find((p) => p.id === id);
  if (found === undefined) assert.fail(`没有 ${id} 这一条`);
  return found;
}

function hits(id: string, text: string): boolean {
  return new RegExp(pattern(id).regex).test(text);
}

test('[CR-14] 密钥模式：11 第 3.2 节的初值去掉作废的代理凭据（C-94）共五条，种类与 10 第 4.4 节的命中种类对得上', () => {
  assert.deepEqual(SECRET_PATTERNS.map((p) => [p.id, p.kind]), [
    ['login-code', 'product_token'], ['desktop-session-token', 'product_token'], ['device-token', 'product_token'],
    ['pem-private-key', 'private_key_header'], ['fake-secret', 'fake_secret'],
  ]);
  for (const p of SECRET_PATTERNS) assert.match(p.ref, /\d+ 第 [\d.]+ 节|CR-\d+/, p.id);
  assert.ok(Object.isFrozen(SECRET_PATTERNS) && SECRET_PATTERNS.every((p) => Object.isFrozen(p)));
});

test('[CR-14] 每条命中自己的样例：三种令牌、PEM 私钥头、FAKE- 前缀', () => {
  assert.ok(hits('login-code', `#code=lgc_${BODY}`));
  assert.ok(hits('desktop-session-token', `Bearer ses_${BODY}`));
  assert.ok(hits('device-token', `"dvt_${BODY}"`));
  assert.ok(hits('pem-private-key', `${PEM}\nMIIE`));
  assert.ok(hits('pem-private-key', ['-----BEGIN', 'PRIVATE', 'KEY-----'].join(' ')));
  assert.ok(hits('fake-secret', `key=${'FAKE-'}x7Yq`));
});

test('[CR-14] 不命中相近的写法：42 个字符、标识 ssn_、公钥头、只有前缀', () => {
  assert.ok(!hits('login-code', `lgc_${BODY.slice(1)}`));
  assert.ok(!hits('desktop-session-token', `ssn_${BODY}`));
  assert.ok(!hits('desktop-session-token', makeId('ssn', 1, { next: () => 0.1 })));
  assert.ok(!hits('pem-private-key', ['-----BEGIN', 'PUBLIC', 'KEY-----'].join(' ')));
  assert.ok(!hits('fake-secret', 'FAKE- 前缀'));
});

test('数据文件里的正则源码、编号、出处都不会被任何一条命中（check:secrets 扫到这个文件不报）', () => {
  const fileText = JSON.stringify(SECRET_PATTERNS, null, 2);
  for (const p of SECRET_PATTERNS) assert.ok(!new RegExp(p.regex).test(fileText), p.id);
});

test('[CR-03] 数据文件的校验：版本、种类、正则能否编译、编号重复都查', () => {
  const good = { version: 1, patterns: [{ id: 'a', kind: 'fake_secret', regex: 'FAKE-x', ref: 'CR-14' }] };
  assert.equal(secretPatternFile.check(good).ok, true);
  const issuesOf = (value: unknown): string[] => {
    const result = secretPatternFile.check(value);
    return result.ok ? [] : result.issues.map((issue) => `${issue.path} ${issue.message}`);
  };
  assert.deepEqual(issuesOf({ ...good, version: 2 }), ['version 应为 1，实际是数']);
  assert.notDeepEqual(issuesOf({ version: 1, patterns: [{ id: 'a', kind: 'proxy_credential', regex: 'x', ref: 'x' }] }), []);
  assert.deepEqual(issuesOf({ version: 1, patterns: [{ id: 'a', kind: 'api_key', regex: '(', ref: 'x' }] }), [
    'patterns[0].kind 应为 "product_token"、"private_key_header"、"fake_secret" 之一，实际是字符串',
    'patterns[0].regex 不符合：能编译的 JavaScript 正则',
  ]);
  assert.deepEqual(issuesOf({ version: 1, patterns: [good.patterns[0], good.patterns[0]] }), [' 不符合：id 不重复']);
});

test('所有 Node 进程的启动参数都带 --disable-sigusr1（11 第 9.1 节；10 SR-44），常量改不动', () => {
  assert.deepEqual([...NODE_REQUIRED_ARGS], ['--disable-sigusr1']);
  assert.ok(Object.isFrozen(NODE_REQUIRED_ARGS));
  assert.ok(!NODE_REQUIRED_ARGS.some((arg) => arg.startsWith('--inspect')));
});
