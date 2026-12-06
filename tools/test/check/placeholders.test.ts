import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../../check/placeholders.js';
import { runFixture } from '../support.js';

test('[CR-22] check:placeholders 的 fail 样例：七种标记没登记就报，条目缺字段、编号重复、已找不到也报', async () => {
  const { report, mismatch, rulesCovered } = await runFixture(check, 'placeholders', 'fail');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'fail');
  assert.deepEqual(rulesCovered, check.rules);
});

test('[CR-22] check:placeholders 的 pass 样例：登记过的、不是整词的、范围外的、清单本身都不报', async () => {
  const { report, mismatch } = await runFixture(check, 'placeholders', 'pass');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'pass');
});
