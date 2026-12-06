import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judgeUiCase, parseUiSummary } from '../../accept/judge/ui-case.js';

const PASS = 'x\nTEST-UI PASS files=1 tests=1 pass=1 fail=0 report=out/reports/ui-1.ndjson\n';

test('[1-4] 界面用例：恰好一个文件、至少一条测试、没有失败、退出码 0 才算通过', () => {
  assert.deepEqual(judgeUiCase('disconnect', { code: 0, output: PASS }), []);
  assert.deepEqual(parseUiSummary(PASS), { verdict: 'PASS', files: 1, tests: 1, pass: 1, fail: 0 });
});

test('[1-4] 界面用例：没有总结行、失败、名字没对上任何文件、对上多个、退出码非 0，各自报出来', () => {
  assert.match(judgeUiCase('x', { code: 1, output: '' }).join('；'), /没有 TEST-UI 总结行/);
  assert.match(judgeUiCase('x', { code: 1, output: '失败：[1-4] 断开\nTEST-UI FAIL files=1 tests=1 pass=0 fail=1 report=r\n' }).join('；'), /退出码 1.*FAIL.*1 条失败.*失败：\[1-4\] 断开/);
  assert.match(judgeUiCase('x', { code: 1, output: 'TEST-UI FAIL files=0 （没有）\n' }).join('；'), /0 个用例文件/);
  assert.match(judgeUiCase('x', { code: 0, output: 'TEST-UI PASS files=2 tests=2 pass=2 fail=0 report=r\n' }).join('；'), /2 个用例文件/);
  assert.match(judgeUiCase('x', { code: 0, output: 'TEST-UI PASS files=1 tests=0 pass=0 fail=0 report=r\n' }).join('；'), /一条测试都没跑/);
});
