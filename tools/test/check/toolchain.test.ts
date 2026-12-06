import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCheck, type ToolchainEnv } from '../../check/toolchain.js';
import { runFixture } from '../support.js';

const good: ToolchainEnv = { node: 'v26.13.0', sqlite: '3.54.0', typescript: '6.0.3', xcode: { version: '26.6', build: '17F113' } };

test('check:toolchain 的 fail 样例：Node、SQLite、TypeScript、附带 Node 的摘要、Xcode、最低系统版本对不上都报', async () => {
  const { report, mismatch, rulesCovered } = await runFixture(createCheck(() => ({ ...good, sqlite: '3.50.4' })), 'toolchain', 'fail');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'fail');
  assert.deepEqual(rulesCovered, ['check:toolchain']);
});

test('check:toolchain 的 pass 样例：macOS 上全部一致，不在 macOS 上不查 Xcode', async () => {
  for (const env of [good, { node: good.node, sqlite: good.sqlite, typescript: good.typescript }]) {
    const { report, mismatch } = await runFixture(createCheck(() => env), 'toolchain', 'pass');
    assert.equal(mismatch, '');
    assert.equal(report.result, 'pass');
  }
});

test('xcodebuild 跑不起来也报，报在 toolchain.json 的 xcodeBuild 上', async () => {
  const { report } = await runFixture(createCheck(() => ({ ...good, xcode: { error: '找不到 xcodebuild' } })), 'toolchain', 'pass');
  assert.deepEqual(report.findings.map((f) => `${f.file}:${f.line}`), ['packaging/macos/toolchain.json:3']);
});
