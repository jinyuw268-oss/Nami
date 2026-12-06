import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACCESS_LIST, check } from '../../check/access.js';
import { runCheck } from '../../check/lib/run.js';
import { makeTempDir, runFixture, writeFiles } from '../support.js';

test('[CR-10] check:access 的 fail 样例：SQLite、事实表、信封、标准输入输出、密钥库的受限方法出现在不许的位置，都报且不多报', async () => {
  const { report, mismatch, rulesCovered } = await runFixture(check, 'access', 'fail');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'fail');
  assert.deepEqual(rulesCovered, check.rules);
});

test('[CR-10] check:access 的 pass 样例：清单允许的位置，以及同名的别的东西（子进程的 stdout、别的 use 方法、只带 seq 的对象）都不报', async () => {
  const { report, mismatch } = await runFixture(check, 'access', 'pass');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'pass');
});

function repoWith(list: string | undefined): string {
  const root = makeTempDir('access-list');
  writeFiles(root, {
    'package.json': '{ "name": "@product/root", "workspaces": ["packages/*", "packages/plugins/*"] }\n',
    'packages/kernel/package.json': '{ "name": "@product/kernel", "version": "0.0.0" }\n',
    'packages/kernel/src/a.ts': 'export const a = 1;\n',
    ...(list === undefined ? {} : { [ACCESS_LIST]: list }),
  });
  return root;
}

const RULES = ['sqlite', 'journal-file', 'envelope', 'stdio', 'secret-use', 'secret-find-by-digest', 'secret-read-plugin-secret'];
function listOf(override: Record<string, unknown>): string {
  const rules = Object.fromEntries(RULES.map((name) => [name, { allow: ['packages/plugins/journal/'], ref: '11 CR-10' }]));
  return `${JSON.stringify({ rules: { ...rules, ...override } }, null, 2)}\n`;
}

test('[CR-10] 清单不在、不是 JSON、少了或多了规则、路径不在 packages/ 下或不以 / 结尾、缺 ref，都报在清单上', async () => {
  const cases: readonly [string, string | undefined][] = [
    ['不在', undefined],
    ['不是 JSON', '{ "rules": '],
    ['少一条', listOf({ stdio: undefined })],
    ['多一条', listOf({ extra: { allow: ['packages/x/'], ref: 'r' } })],
    ['不在 packages/', listOf({ sqlite: { allow: ['tools/'], ref: 'r' } })],
    ['不以 / 结尾', listOf({ sqlite: { allow: ['packages/plugins/journal'], ref: 'r' } })],
    ['缺 ref', listOf({ sqlite: { allow: ['packages/plugins/journal/'] } })],
  ];
  for (const [label, list] of cases) {
    const report = await runCheck(check, repoWith(list), { kind: 'all' });
    assert.equal(report.result, 'fail', label);
    assert.ok(report.findings.length > 0 && report.findings.every((f) => f.rule === 'CR-10' && f.file === ACCESS_LIST), label);
  }
  const ok = await runCheck(check, repoWith(listOf({})), { kind: 'all' });
  assert.equal(ok.result, 'pass');
});
