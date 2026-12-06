import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../../check/direction.js';
import { runCheck } from '../../check/lib/run.js';
import { makeTempDir, runFixture, writeFiles } from '../support.js';

test('[CR-04] [E-01] [E-08] [E-16] check:direction 的 fail 样例：反向、插件互引、引 service 与 ui、越包、深层导入、成环、声明与导入不一致、共用包里的 node:，都报且不多报', async () => {
  const { report, mismatch, rulesCovered } = await runFixture(check, 'direction', 'fail');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'fail');
  assert.deepEqual(rulesCovered, check.rules);
});

test('[CR-04] [E-01] [E-08] [E-16] check:direction 的 pass 样例：照 00 第 7.2 节的图写的小仓库，共用包的 test/ 用 node:test 不报', async () => {
  const { report, mismatch } = await runFixture(check, 'direction', 'pass');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'pass');
});

test('[E-01] 反向依赖：protocol 导入 contracts 报在那一行，说明和写法都带包名', async () => {
  const { report } = await runFixture(check, 'direction', 'fail');
  const hit = report.findings.find((f) => f.file === 'packages/protocol/src/index.ts' && f.rule === 'E-01');
  assert.equal(hit?.line, 3);
  assert.match(hit?.message ?? '', /@product\/protocol.*@product\/contracts/);
  assert.match(hit?.hint ?? '', /protocol 不依赖任何包/);
});

test('[E-16] 成环只报一次，报在环里排在最前的那条导入上', async () => {
  const { report } = await runFixture(check, 'direction', 'fail');
  const cycles = report.findings.filter((f) => f.message.startsWith('包之间成环'));
  assert.deepEqual(cycles.map((f) => `${f.file}:${f.line}`), ['packages/contracts/src/index.ts:1']);
});

test('[CR-04] 共用包的 test/ 可以用 node:，src/ 不行；其他包的 src/ 可以用 node:', async () => {
  const root = makeTempDir('direction-node');
  const pkg = (name: string): string => `{ "name": "@product/${name}", "version": "0.0.0" }\n`;
  writeFiles(root, {
    'package.json': '{ "name": "@product/root", "workspaces": ["packages/*"] }\n',
    'packages/protocol/package.json': pkg('protocol'),
    'packages/protocol/src/a.ts': "import fs from 'node:fs';\nexport const a = fs;\n",
    'packages/protocol/test/a.test.ts': "import fs from 'node:fs';\nexport const b = fs;\n",
    'packages/kernel/package.json': pkg('kernel'),
    'packages/kernel/src/a.ts': "import fs from 'node:fs';\nexport const c = fs;\n",
  });
  const report = await runCheck(check, root, { kind: 'all' });
  assert.deepEqual(report.findings.map((f) => `${f.rule} ${f.file}:${f.line}`), ['CR-04 packages/protocol/src/a.ts:1']);
});

test('[E-16] --files 只选 package.json 时，涉及它的“声明了没导入”仍会报出来', async () => {
  const root = makeTempDir('direction-related');
  writeFiles(root, {
    'package.json': '{ "name": "@product/root", "workspaces": ["packages/*"] }\n',
    'packages/protocol/package.json': '{ "name": "@product/protocol", "version": "0.0.0" }\n',
    'packages/contracts/package.json': '{ "name": "@product/contracts", "version": "0.0.0", "dependencies": { "@product/protocol": "0.0.0" } }\n',
    'packages/contracts/src/a.ts': 'export const a = 1;\n',
  });
  const report = await runCheck(check, root, { kind: 'files', files: ['packages/contracts/src/a.ts'] });
  assert.deepEqual(report.findings.map((f) => `${f.rule} ${f.file}`), ['E-16 packages/contracts/package.json']);
});

test('[E-01] 不在 00 第 7.1 节里的包要报，不静默放行', async () => {
  const root = makeTempDir('direction-unknown');
  writeFiles(root, {
    'package.json': '{ "name": "@product/root", "workspaces": ["packages/*"] }\n',
    'packages/extra/package.json': '{ "name": "@product/extra", "version": "0.0.0" }\n',
    'packages/extra/src/a.ts': 'export const a = 1;\n',
  });
  const report = await runCheck(check, root, { kind: 'all' });
  assert.deepEqual(report.findings.map((f) => `${f.rule} ${f.file}`), ['E-01 packages/extra/package.json']);
});
