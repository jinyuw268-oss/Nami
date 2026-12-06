import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../../check/size.js';
import { runFixture } from '../support.js';

test('[CR-20] check:size 的 fail 样例：源文件过 600 行、测试过 800 行，报在超出的第一行', async () => {
  const { report, mismatch, rulesCovered } = await runFixture(check, 'size', 'fail');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'fail');
  assert.deepEqual(rulesCovered, check.rules);
});

test('[CR-20] check:size 的 pass 样例：正好到上限、测试目录里的辅助文件、JSON 与文档都不报', async () => {
  const { report, mismatch } = await runFixture(check, 'size', 'pass');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'pass');
});
