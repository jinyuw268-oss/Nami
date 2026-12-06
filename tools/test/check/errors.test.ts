import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../../check/errors.js';
import { runFixture } from '../support.js';

test('[CR-05] check:errors 的 fail 样例：空 catch、没用到错误变量、catch {} 不带预期失败注释、回调为空的 .catch 与 .then 的第二个参数都报', async () => {
  const { report, mismatch, rulesCovered } = await runFixture(check, 'errors', 'fail');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'fail');
  assert.deepEqual(rulesCovered, check.rules);
});

test('[CR-05] check:errors 的 pass 样例：预期失败加注释并只处理一种、用到错误变量、.catch 里有处理或重新抛出都不报', async () => {
  const { report, mismatch } = await runFixture(check, 'errors', 'pass');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'pass');
});
