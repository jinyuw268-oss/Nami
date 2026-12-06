import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check, UICLOCK_LIST } from '../../check/uiclock.js';
import { repoRoot } from '../../check/lib/files.js';
import { readJsonFile } from '../../check/lib/json.js';
import { runCheck } from '../../check/lib/run.js';
import { makeTempDir, runFixture, writeFiles } from '../support.js';

test('[CR-24] [E-02] check:uiclock 的 fail 样例：画面时钟目录以外的计时与逐帧回调、PixiJS 的逐帧循环、样式里的过渡与动画，都报且不多报', async () => {
  const { report, mismatch, rulesCovered } = await runFixture(check, 'uiclock', 'fail');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'fail');
  assert.deepEqual(rulesCovered, check.rules);
});

test('[CR-24] [E-02] check:uiclock 的 pass 样例：画面时钟目录里的计时、注入对象上的同名方法、同名的属性与声明、类型位置、注释与字符串、自定义属性、范围以外的文件，都不报', async () => {
  const { report, mismatch } = await runFixture(check, 'uiclock', 'pass');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'pass');
});

function repoWith(list: string | undefined): string {
  const root = makeTempDir('uiclock-list');
  writeFiles(root, {
    'packages/ui/src/app.ts': 'export const t = setTimeout(() => undefined, 1);\n',
    ...(list === undefined ? {} : { [UICLOCK_LIST]: list }),
  });
  return root;
}

test('[CR-24] 清单不在、不是合法 JSON、没有 clockDir、写成别的类型、不以 / 结尾、不在 packages/ui/src/ 下、就是 packages/ui/src/ 本身，都报在清单上，不静默当成全放行', async () => {
  const cases: readonly [string, string | undefined][] = [
    ['不在', undefined],
    ['不是 JSON', '{ "clockDir": '],
    ['没有 clockDir', '{}\n'],
    ['clockDir 不是字符串', '{ "clockDir": 3 }\n'],
    ['不以 / 结尾', '{ "clockDir": "packages/ui/src/clock" }\n'],
    ['不在 packages/ui/src/ 下', '{ "clockDir": "packages/protocol/src/clock/" }\n'],
    ['整个 src 都放行等于没有检查', '{ "clockDir": "packages/ui/src/" }\n'],
  ];
  for (const [label, list] of cases) {
    const report = await runCheck(check, repoWith(list), { kind: 'all' });
    assert.deepEqual(report.findings.map((f) => `${f.rule} ${f.file}`), [`CR-24 ${UICLOCK_LIST}`], label);
  }
});

test('[CR-24] 清单对的时候，画面时钟目录以外的 app.ts 里的 setTimeout 要报，位置准确', async () => {
  const report = await runCheck(check, repoWith('{ "clockDir": "packages/ui/src/clock/" }\n'), { kind: 'all' });
  assert.deepEqual(report.findings.map((f) => `${f.rule} ${f.file}:${f.line}:${f.col}`), ['CR-24 packages/ui/src/app.ts:1:18']);
});

test('[CR-24] 仓库里的 uiclock.json 写的是 07 第 2.2 节的画面时钟目录 packages/ui/src/clock/', () => {
  assert.equal(readJsonFile(repoRoot, UICLOCK_LIST).value['clockDir'], 'packages/ui/src/clock/');
});
