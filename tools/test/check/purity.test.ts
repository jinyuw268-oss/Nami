import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check, PURITY_LIST } from '../../check/purity.js';
import { repoRoot } from '../../check/lib/files.js';
import { isRecord, readJsonFile } from '../../check/lib/json.js';
import { runCheck } from '../../check/lib/run.js';
import { makeTempDir, runFixture, writeFiles } from '../support.js';

test('[CR-09] [E-03] [E-11] check:purity 的 fail 样例：时钟、随机数、I/O、清单外的引用、没排序的遍历、读模型文字，都报且不多报', async () => {
  const { report, mismatch, rulesCovered } = await runFixture(check, 'purity', 'fail');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'fail');
  assert.deepEqual(rulesCovered, check.rules);
});

test('[CR-09] [E-03] [E-11] check:purity 的 pass 样例：同名的属性、声明、类型、字符串，排过序的遍历，清单外的目录和测试，都不报', async () => {
  const { report, mismatch } = await runFixture(check, 'purity', 'pass');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'pass');
});

function repoWith(list: string | undefined): string {
  const root = makeTempDir('purity-list');
  writeFiles(root, {
    'package.json': '{ "name": "@product/root", "workspaces": ["packages/*", "packages/plugins/*"] }\n',
    'packages/projection/package.json': '{ "name": "@product/projection", "version": "0.0.0" }\n',
    'packages/plugins/policy/package.json': '{ "name": "@product/policy", "version": "0.0.0" }\n',
    'packages/projection/src/a.ts': 'export const a = Date.now();\n',
    ...(list === undefined ? {} : { [PURITY_LIST]: list }),
  });
  return root;
}

test('[CR-09] 清单不在、不是合法 JSON、是空的、条目缺字段或目录不以 / 结尾，都报在清单上，不静默当成没有要查的目录', async () => {
  const cases: readonly [string, string | undefined][] = [
    ['不在', undefined],
    ['不是 JSON', '{ "dirs": [ '],
    ['空清单', '{ "dirs": [] }\n'],
    ['缺 ref', '{ "dirs": [{ "dir": "packages/projection/src/" }] }\n'],
    ['不以 / 结尾', '{ "dirs": [{ "dir": "packages/projection/src", "ref": "11 第 3.2 节" }] }\n'],
  ];
  for (const [label, list] of cases) {
    const report = await runCheck(check, repoWith(list), { kind: 'all' });
    assert.deepEqual(report.findings.map((f) => `${f.rule} ${f.file}`), [`CR-09 ${PURITY_LIST}`], label);
  }
});

test('[CR-09] 清单里的目录不在任何包的 src/ 下（包名写错）要报；包在、目录还没建（policy 的 pure/ 等 P1-15）不报', async () => {
  const typo = await runCheck(check, repoWith('{ "dirs": [{ "dir": "packages/projektion/src/", "ref": "x" }] }\n'), { kind: 'all' });
  assert.deepEqual(typo.findings.map((f) => `${f.rule} ${f.file}:${f.line}`), [`CR-09 ${PURITY_LIST}:1`]);
  const notYet = await runCheck(check, repoWith('{ "dirs": [{ "dir": "packages/projection/src/", "ref": "x" }, { "dir": "packages/plugins/policy/src/pure/", "ref": "y" }] }\n'), { kind: 'all' });
  assert.deepEqual(notYet.findings.map((f) => `${f.rule} ${f.file}:${f.line}`), ['E-11 packages/projection/src/a.ts:1']);
});

test('[CR-09] 仓库里的 purity.json 一次写全 11 第 3.2 节的三处目录，每处带出处', () => {
  const list = readJsonFile(repoRoot, PURITY_LIST).value['dirs'];
  const entries = Array.isArray(list) ? list.filter(isRecord) : [];
  assert.deepEqual(entries.map((entry) => entry['dir']), ['packages/projection/src/', 'packages/projection/src/scene/', 'packages/plugins/policy/src/pure/']);
  assert.ok(entries.every((entry) => typeof entry['ref'] === 'string' && entry['ref'] !== ''));
});
