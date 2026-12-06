import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../../check/text.js';
import { runFixture } from '../support.js';

test('check:text 的 fail 样例：BOM、非 UTF-8、CR、末尾没换行、行尾空白、看不见的字符都报，不多报', async () => {
  const { report, mismatch, rulesCovered } = await runFixture(check, 'text', 'fail');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'fail');
  assert.deepEqual(rulesCovered, check.rules);
});

test('check:text 的 pass 样例：正常文本、空文件、二进制文件都不报', async () => {
  const { report, mismatch } = await runFixture(check, 'text', 'pass');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'pass');
});
