import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { CheckDefinition, RawFinding } from '../../../check/lib/report.js';
import { main, runCheck } from '../../../check/lib/run.js';
import { makeTempDir, writeFiles } from '../../support.js';

// Only for minor tests:...txt Every in the file contains BAD The line.
function badLines(extra: Partial<CheckDefinition> = {}): CheckDefinition {
  return {
    name: 'toy',
    rules: ['check:toy'],
    run(ctx) {
      const found: RawFinding[] = [];
      for (const file of ctx.files.filter((f) => f.endsWith('.txt'))) {
        ctx.readText(file).split('\n').forEach((text, i) => {
          if (text.includes('BAD')) found.push({ rule: 'check:toy', file, line: i + 1, col: text.indexOf('BAD') + 1, message: '有 BAD', hint: '删掉' });
        });
      }
      return found;
    },
    ...extra,
  };
}

function repoWith(files: Record<string, string>): string {
  const dir = makeTempDir('run');
  writeFiles(dir, files);
  return dir;
}

test('全部文件：问题排好序，范围记文件数', async () => {
  const root = repoWith({ 'b.txt': 'ok\nBAD\n', 'a.txt': 'BAD\n' });
  const report = await runCheck(badLines(), root, { kind: 'all' });
  assert.equal(report.result, 'fail');
  assert.deepEqual(report.scope, { mode: 'all', files: 2 });
  assert.deepEqual(report.findings.map((f) => `${f.file}:${f.line}:${f.col}`), ['a.txt:1:1', 'b.txt:2:1']);
});

test('--files 只查所选文件；related 涉及所选文件的问题也报；fileScoped 为 false 时不过滤', async () => {
  const root = repoWith({ 'a.txt': 'BAD\n', 'b.txt': 'BAD\n', 'package.json': '{}\n' });
  const only = await runCheck(badLines(), root, { kind: 'files', files: ['b.txt'] });
  assert.deepEqual(only.findings.map((f) => f.file), ['b.txt']);
  assert.equal(only.scope.mode, 'files');
  const related: CheckDefinition = { ...badLines(), run: (ctx) => ctx.allFiles().filter((f) => f.endsWith('.txt')).map((file) => ({ rule: 'check:toy', file, line: 1, col: 1, message: 'm', hint: 'h', related: ['package.json'] })) };
  assert.equal((await runCheck(related, root, { kind: 'files', files: ['package.json'] })).findings.length, 2);
  const unscoped = await runCheck({ ...badLines(), fileScoped: false, run: () => [{ rule: 'check:toy', file: 'a.txt', line: 1, col: 1, message: 'm', hint: 'h' }] }, root, { kind: 'files', files: ['b.txt'] });
  assert.equal(unscoped.findings.length, 1);
});

test('检查自己抛错：结果是 error，带原因', async () => {
  const root = repoWith({ 'a.txt': 'ok\n' });
  const report = await runCheck({ ...badLines(), run: () => { throw new Error('读不到配置'); } }, root, { kind: 'all' });
  assert.equal(report.result, 'error');
  assert.equal(report.error, '读不到配置');
});

test('豁免：用到的记进 allowUsed，不再匹配的条目本身算问题', async () => {
  const root = repoWith({
    'a.txt': 'BAD one\nBAD two\n',
    'tools/check/allow/toy.json': JSON.stringify({ entries: [
      { file: 'a.txt', match: 'BAD one', reason: '测试', ref: '11 第 3.1 节', approvedBy: 'user', approvedAt: '2026-11-11' },
      { file: 'gone.txt', match: 'BAD', reason: '测试', ref: '11 第 3.1 节', approvedBy: 'user', approvedAt: '2026-11-11' },
    ] }, null, 2),
  });
  const report = await runCheck(badLines({ allow: true }), root, { kind: 'all' });
  assert.deepEqual(report.allowUsed, [{ file: 'a.txt', entry: 'BAD one', reason: '测试', ref: '11 第 3.1 节' }]);
  assert.deepEqual(report.findings.map((f) => `${f.file}:${f.line}`), ['a.txt:2', 'tools/check/allow/toy.json:12']);
});

test('命令行：打印 FAIL 行与末行，写 --json，返回退出码', async () => {
  const root = repoWith({ 'a.txt': 'BAD\n' });
  const lines: string[] = [];
  const json = path.join(root, 'report.json');
  const code = await main(badLines(), ['--root', root, '--json', json], (line) => lines.push(line));
  assert.equal(code, 1);
  assert.deepEqual(lines, ['FAIL check:toy a.txt:1:1 有 BAD → 删掉（见 11 第 3.2 节 check:toy）', 'CHECK toy FAIL findings=1 allow_used=0']);
  assert.match(fs.readFileSync(json, 'utf8'), /"check": "toy"/);
  const bad: string[] = [];
  assert.equal(await main(badLines(), ['--nope'], (line) => bad.push(line)), 2);
  assert.deepEqual(bad, ['ERROR 不认识的参数：--nope', 'CHECK toy FAIL findings=0 allow_used=0']);
});

test('豁免条目的批准人：默认 user 或 architect 都行；architect 的 ref 要有台账或裁决编号；别的写法不放行', async () => {
  const entry = (extra: Record<string, string>): Record<string, string> => ({ file: 'a.txt', match: 'BAD', reason: '测试', ref: '裁决 Z-216', approvedBy: 'architect', approvedAt: '2026-11-12', ...extra });
  const cases: [string, Record<string, string>, boolean][] = [
    ['architect-ok', entry({}), true],
    ['user-ok', entry({ approvedBy: 'user', ref: '11 第 3.1 节' }), true],
    ['architect-no-id', entry({ ref: '11 第 3.1 节' }), false],
    ['someone-else', entry({ approvedBy: 'assistant' }), false],
  ];
  for (const [label, item, ok] of cases) {
    const root = repoWith({ 'a.txt': 'BAD\n', 'tools/check/allow/toy.json': JSON.stringify({ entries: [item] }, null, 2) });
    const report = await runCheck(badLines({ allow: true }), root, { kind: 'all' });
    assert.equal(report.allowUsed.length === 1 && report.findings.length === 0, ok, `${label}: ${report.findings.map((f) => f.message).join(' | ')}`);
  }
});
