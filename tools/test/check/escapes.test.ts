import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../../check/escapes.js';
import { runCheck } from '../../check/lib/run.js';
import { makeTempDir, runFixture, writeFiles } from '../support.js';

test('[CR-02] check:escapes 的 fail 样例：any、非空断言、as unknown as、@ts- 指令、exec 一族、shell 选项、拼命令字符串都报', async () => {
  const { report, mismatch, rulesCovered } = await runFixture(check, 'escapes', 'fail');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'fail');
  assert.deepEqual(rulesCovered, check.rules);
});

test('[CR-03] check:escapes 的 pass 样例：定义 parseJson 的 protocol/src/json.ts 里的 JSON.parse、TypeScript 自带的 JSON 解析、注释与字符串里的指令字样都不报', async () => {
  const { report, mismatch } = await runFixture(check, 'escapes', 'pass');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'pass');
});

test('[CR-02] check:escapes 的豁免：写明文件和那一行的条目放行，条目不再放行任何问题就算问题', async () => {
  const root = makeTempDir('escapes-allow');
  writeFiles(root, {
    'package.json': '{ "name": "@x/root", "private": true, "workspaces": ["packages/*"] }\n',
    'packages/demo/src/cast.ts': 'export const v = (1 as unknown) as string;\n',
    'tools/check/allow/escapes.json': `${JSON.stringify({ entries: [{ file: 'packages/demo/src/cast.ts', match: 'as string', reason: '测校验函数要构造非法输入', ref: 'CR-02', approvedBy: 'user', approvedAt: '2026-11-11' }] })}\n`,
  });
  const used = await runCheck(check, root, { kind: 'all' });
  assert.equal(used.result, 'pass');
  assert.equal(used.allowUsed.length, 1);
  writeFiles(root, { 'packages/demo/src/cast.ts': 'export const v = 1;\n' });
  const unused = await runCheck(check, root, { kind: 'all' });
  assert.equal(unused.result, 'fail');
  assert.equal(unused.findings[0]?.file, 'tools/check/allow/escapes.json');
});
