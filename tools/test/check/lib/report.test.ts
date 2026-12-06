import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exitCodeOf, formatFinding, sortFindings, summaryLine, type CheckReport, type Finding } from '../../../check/lib/report.js';

const finding: Finding = { rule: 'CR-16', file: 'packages/a/test/x.test.ts', line: 3, col: 5, message: '用了 it.skip', hint: '删掉 .skip' };

function report(result: CheckReport['result'], findings: Finding[]): CheckReport {
  return { check: 'tests', rules: ['CR-15', 'CR-16'], scope: { mode: 'all', files: 2 }, result, findings, allowUsed: [], startedAt: 0, durationMs: 1 };
}

test('FAIL 行带规则号、位置、说明、改法，CR 编号指向 11 第 2.2 节', () => {
  assert.equal(formatFinding(finding), 'FAIL CR-16 packages/a/test/x.test.ts:3:5 用了 it.skip → 删掉 .skip（见 11 第 2.2 节 CR-16）');
});

test('没有 CR 编号的检查用检查名当规则号，指向 11 第 3.2 节', () => {
  const line = formatFinding({ ...finding, rule: 'check:text' });
  assert.match(line, /^FAIL check:text /);
  assert.match(line, /（见 11 第 3\.2 节 check:text）$/);
});

test('E 编号指向 00 第 2 节', () => {
  assert.match(formatFinding({ ...finding, rule: 'E-07' }), /（见 00 第 2 节 E-07）$/);
});

test('末行：通过、有问题、脚本出错', () => {
  assert.equal(summaryLine(report('pass', [])), 'CHECK tests PASS findings=0 allow_used=0');
  assert.equal(summaryLine(report('fail', [finding])), 'CHECK tests FAIL findings=1 allow_used=0');
  assert.equal(summaryLine(report('error', [])), 'CHECK tests FAIL findings=0 allow_used=0');
});

test('退出码：0 通过、1 有问题、2 脚本自己出错', () => {
  assert.deepEqual([exitCodeOf(report('pass', [])), exitCodeOf(report('fail', [finding])), exitCodeOf(report('error', []))], [0, 1, 2]);
});

test('问题按文件、行、列排序', () => {
  const b = { ...finding, file: 'a.ts', line: 9 };
  const c = { ...finding, file: 'a.ts', line: 2, col: 7 };
  const d = { ...finding, file: 'a.ts', line: 2, col: 1 };
  assert.deepEqual(sortFindings([finding, b, c, d]).map((f) => `${f.file}:${f.line}:${f.col}`), ['a.ts:2:1', 'a.ts:2:7', 'a.ts:9:5', 'packages/a/test/x.test.ts:3:5']);
});
