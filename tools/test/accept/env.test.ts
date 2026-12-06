import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseChangedTests } from '../../accept/env.js';

test('accept 环境：从提交说明里找“测试改动”写了原因的提交，写“无”的不算', () => {
  const log = [
    'abc1234\x1ftsconfig: 拆测试工程\n\n为什么：x\n测试改动：check:tsconfig 的样例随新规则调整\n大改动：无\n\x1e',
    'def5678\x1fescapes: 新增\n\n测试改动：无\n大改动：无\n\x1e',
    '0123456\x1f没有这一行的提交\n\x1e',
    '89abcde\x1fx\n\n测试改动: 英文冒号也认\n\x1e',
  ].join('\n');
  assert.deepEqual(parseChangedTests(log), [
    { commit: 'abc1234', reason: 'check:tsconfig 的样例随新规则调整' },
    { commit: '89abcde', reason: '英文冒号也认' },
  ]);
  assert.deepEqual(parseChangedTests(''), []);
});
