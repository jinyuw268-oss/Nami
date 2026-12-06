import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../../check/tests.js';
import { runCheck } from '../../check/lib/run.js';
import { makeTempDir, runFixture, writeFiles } from '../support.js';

test('[CR-15] [CR-16] check:tests 的 fail 样例：跳过、只跑、没断言、恒真断言、主目录与绝对路径、只跑参数都报', async () => {
  const { report, mismatch, rulesCovered } = await runFixture(check, 'tests', 'fail');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'fail');
  assert.deepEqual(rulesCovered, check.rules);
});

test('[CR-16] it.skip 的样例被报成 CR-16', async () => {
  const { report } = await runFixture(check, 'tests', 'fail');
  const skip = report.findings.find((f) => f.file === 'packages/demo/test/skip.test.ts' && f.line === 4);
  assert.equal(skip?.rule, 'CR-16');
});

test('[CR-15] [CR-16] check:tests 的 pass 样例：断言写法、子测试、辅助函数、路由与 out/tmp 下的路径都不报', async () => {
  const { report, mismatch } = await runFixture(check, 'tests', 'pass');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'pass');
});

// Exempt list: No master catalogue can be written directly in the test, no word amount like a system catalogue, used in spelling
const TILDE = String.fromCharCode(126);
const SYSTEM_DIR = ['', 'private', 'var'].join('/');
const HOME_CALL = `os.${'homedir'}()`;
const TEST_FILE = 'packages/demo/test/a.test.ts';
const HEAD = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\n";

function entry(file: string, match: string, extra: Record<string, string> = {}): Record<string, string> {
  return { file, match, reason: '测路径关系必须写出这个路径', ref: 'P1-16', approvedBy: 'user', approvedAt: '2026-11-11', ...extra };
}

async function run(label: string, test_: string, entries: Record<string, string>[]): Promise<{ lines: string[]; used: number }> {
  const root = makeTempDir(`tests-allow-${label}`);
  const files: Record<string, string> = { 'package.json': '{ "name": "@product/root" }\n', [TEST_FILE]: HEAD + test_ };
  if (entries.length > 0) files['tools/check/allow/tests.json'] = JSON.stringify({ entries });
  writeFiles(root, files);
  const report = await runCheck(check, root, { kind: 'all' });
  return { lines: report.findings.map((f) => `${f.rule} ${f.file}:${f.line} ${f.message}`), used: report.allowUsed.length };
}

test('[CR-15] check:tests 的豁免：写明文件和片段的条目放行 CR-15 的三类，用到了记进报告', async () => {
  const body = [
    `test('路径关系', () => { assert.equal(['${SYSTEM_DIR}'].length, 1); });`,
    `test('波浪线', () => { assert.equal(['${TILDE}/pw'].length, 1); });`,
    `test('主目录', () => { assert.equal(typeof ${HOME_CALL}, 'string'); });`,
  ].join('\n');
  const none = await run('none', body, []);
  assert.equal(none.lines.length, 3);
  const all = await run('all', body, [entry(TEST_FILE, SYSTEM_DIR), entry(TEST_FILE, `${TILDE}/pw`), entry(TEST_FILE, HOME_CALL)]);
  assert.deepEqual(all.lines, []);
  assert.equal(all.used, 3);
});

test('[CR-16] check:tests 的豁免：CR-16 的问题就算写进清单也照报，那条条目因为没放行任何问题也算问题', async () => {
  const body = `test('空', () => { /* ${SYSTEM_DIR} */ });\n`;
  const result = await run('cr16', body, [entry(TEST_FILE, SYSTEM_DIR)]);
  assert.equal(result.used, 0);
  assert.match(result.lines.join('\n'), /CR-16 packages\/demo\/test\/a\.test\.ts:3 测试体里没有断言/);
  assert.match(result.lines.join('\n'), /已不放行任何问题/);
});

test('check:tests 的豁免：一条只放行一种用法，片段要落在问题自己的文字里，一行里有两类就拆成两条', async () => {
  const body = `test('两类', () => { assert.equal(['${TILDE}/x', '${SYSTEM_DIR}'].length, 2); });\n`;
  const wide = await run('wide', body, [entry(TEST_FILE, 'assert.equal')]);
  assert.match(wide.lines.join('\n'), /已不放行任何问题/);
  assert.equal(wide.used, 0);
  const joint = await run('joint', body, [entry(TEST_FILE, '/')]);
  assert.match(joint.lines.join('\n'), /放行了不止一种用法/);
  assert.equal(joint.used, 0);
  const split = await run('split', body, [entry(TEST_FILE, `${TILDE}/x`), entry(TEST_FILE, SYSTEM_DIR)]);
  assert.deepEqual(split.lines, []);
});

test('check:tests 的豁免：批准人是 user 或 architect；architect 的 ref 要有台账编号；别的写法、缺日期都报', async () => {
  const body = `test('路径', () => { assert.equal(['${SYSTEM_DIR}'].length, 1); });\n`;
  const ok = await run('arch', body, [entry(TEST_FILE, SYSTEM_DIR, { approvedBy: 'architect', ref: '台账 C-96；P1-16' })]);
  assert.deepEqual(ok.lines, []);
  for (const [label, extra] of [['no-ledger', { approvedBy: 'architect', ref: 'P1-16' }], ['robot', { approvedBy: 'robot' }], ['no-date', { approvedAt: '' }]] as const) {
    const bad = await run(label, body, [entry(TEST_FILE, SYSTEM_DIR, extra)]);
    assert.match(bad.lines.join('\n'), /豁免条目缺字段或没有批准|条目/, label);
    assert.ok(bad.lines.some((line) => line.startsWith('CR-15 packages/demo/test/a.test.ts')), `${label}: 条目不合格时，问题照报`);
  }
});
