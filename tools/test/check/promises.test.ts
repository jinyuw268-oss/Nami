import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../../check/promises.js';
import { runFixture } from '../support.js';

test('[CR-07] check:promises 的 fail 样例：悬空的 Promise（含 &&、?: 里的、可能是 Promise 的）、交给 forEach 的 async 回调、没 await 的子测试都报', async () => {
  const { report, mismatch, rulesCovered } = await runFixture(check, 'promises', 'fail');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'fail');
  assert.deepEqual(rulesCovered, check.rules);
});

test('[CR-07] check:promises 的 pass 样例：await、return、void、赋值、Promise.all、同步的 forEach、node:test 的顶层调用都不报', async () => {
  const { report, mismatch } = await runFixture(check, 'promises', 'pass');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'pass');
});
