import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../../check/injected.js';
import { runFixture } from '../support.js';

test('[CR-08] check:injected 的 fail 样例：Date、performance、定时器、Math.random、crypto 的随机函数，直接用、解构、经 globalThis、导入都报', async () => {
  const { report, mismatch, rulesCovered } = await runFixture(check, 'injected', 'fail');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'fail');
  assert.deepEqual(rulesCovered, check.rules);
});

test('[CR-08] check:injected 的 pass 样例：注入的接口、Date 只当类型、同名的局部变量与属性、不涉及随机的 crypto、tools/ 都不报', async () => {
  const { report, mismatch } = await runFixture(check, 'injected', 'pass');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'pass');
});
