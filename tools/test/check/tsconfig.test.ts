import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../../check/tsconfig.js';
import { runFixture } from '../support.js';

test('[CR-01] check:tsconfig 的 fail 样例：base 缺项或放宽、包不继承或覆盖、模块设置、共用包的 lib 与 types、引用与依赖不一致都报', async () => {
  const { report, mismatch, rulesCovered } = await runFixture(check, 'tsconfig', 'fail');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'fail');
  assert.deepEqual(rulesCovered, check.rules);
});

test('[CR-01] check:tsconfig 的 pass 样例：照 11 第 2.1 节写的配置、带注释的 tsconfig、外部依赖不要求引用', async () => {
  const { report, mismatch } = await runFixture(check, 'tsconfig', 'pass');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'pass');
});
