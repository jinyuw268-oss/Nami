import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../../check/allowed.js';
import { runCheck } from '../../check/lib/run.js';
import { makeTempDir, runFixture, writeFiles } from '../support.js';

test('[E-09] [CR-25] check:allowed 的 fail 样例：表外与有条件才用的依赖、非精确版本、与白名单不一致、工作区依赖没写自己的版本、锁文件缺 integrity、多出的安装脚本、表外许可证，都报且不多报', async () => {
  const { report, mismatch, rulesCovered } = await runFixture(check, 'allowed', 'fail');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'fail');
  assert.deepEqual(rulesCovered, check.rules);
});

test('[E-09] [CR-25] check:allowed 的 pass 样例：精确版本、带用户确认的有条件依赖、允许的安装脚本、(MIT OR GPL) 取其一、inBundle 不要 integrity', async () => {
  const { report, mismatch } = await runFixture(check, 'allowed', 'pass');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'pass');
  assert.equal(report.allowUsed.length, 0);
});

test('[CR-25] 报告附许可证类别汇总：按许可证表达式原文计数，只数外部依赖', async () => {
  const { report } = await runFixture(check, 'allowed', 'pass');
  assert.deepEqual(report.summary, { licenses: { '(MIT OR GPL-3.0-only)': 1, 'Apache-2.0': 1, ISC: 2, MIT: 1 }, packages: 5 });
});

test('[E-09] 有条件才用的依赖不在表里，说明写的是“有条件才用”，不是泛泛的“不在白名单”', async () => {
  const { report } = await runFixture(check, 'allowed', 'fail');
  const hit = report.findings.find((f) => f.file === 'package.json' && f.line === 6);
  assert.match(hit?.message ?? '', /有条件才用/);
});

test('[CR-25] 工作区包的依赖要写成该包自己的版本，提示里带写法', async () => {
  const { report } = await runFixture(check, 'allowed', 'fail');
  const hit = report.findings.find((f) => f.file === 'packages/demo/package.json' && f.line === 5);
  assert.match(hit?.hint ?? '', /"0\.0\.0"/);
});

test('[CR-25] Swift、Cargo 的非精确写法，提示里写出正确的写法', async () => {
  const { report } = await runFixture(check, 'allowed', 'fail');
  assert.match(report.findings.find((f) => f.file === 'helper/macos/Package.swift' && f.line === 9)?.hint ?? '', /exact:/);
  assert.match(report.findings.find((f) => f.file === 'helper/rust/Cargo.toml' && f.line === 6)?.hint ?? '', /"=x\.y\.z"/);
});

test('[CR-25] 白名单文件不在、写坏了：只报它自己，不把每个依赖都当表外报一遍', async () => {
  const base = {
    'package.json': '{ "name": "@product/root", "workspaces": [], "devDependencies": { "typescript": "6.0.3" } }\n',
    'package-lock.json': '{ "packages": {} }\n',
  };
  const missing = makeTempDir('allowed-missing');
  writeFiles(missing, base);
  const first = await runCheck(check, missing, { kind: 'all' });
  assert.deepEqual(first.findings.map((f) => `${f.rule} ${f.file}`), ['CR-25 tools/check/allowed-deps.json']);
  const broken = makeTempDir('allowed-broken');
  writeFiles(broken, { ...base, 'tools/check/allowed-deps.json': '{ "licenses": {}, "installScripts": {}, "npm": [] }\n' });
  const second = await runCheck(check, broken, { kind: 'all' });
  assert.ok(second.findings.length > 0 && second.findings.every((f) => f.file === 'tools/check/allowed-deps.json'));
});

test('[CR-25] 有 package.json 却没有 package-lock.json 要报', async () => {
  const root = makeTempDir('allowed-nolock');
  writeFiles(root, {
    'package.json': '{ "name": "@product/root", "workspaces": [] }\n',
    'tools/check/allowed-deps.json': '{ "licenses": { "MIT": "" }, "installScripts": {}, "npm": {}, "swift": {}, "cargo": {} }\n',
  });
  const report = await runCheck(check, root, { kind: 'all' });
  assert.deepEqual(report.findings.map((f) => `${f.rule} ${f.file}`), ['CR-25 package-lock.json']);
});

test('[E-09] --files 只选 allowed-deps.json 时，涉及它的表外依赖仍会报出来', async () => {
  const { report: full } = await runFixture(check, 'allowed', 'fail');
  assert.ok(full.findings.some((f) => f.file === 'package.json' && f.line === 8));
  const root = makeTempDir('allowed-related');
  writeFiles(root, {
    'package.json': '{ "name": "@product/root", "workspaces": [], "devDependencies": { "typescript": "6.0.3" } }\n',
    'package-lock.json': '{ "packages": {} }\n',
    'tools/check/allowed-deps.json': '{ "licenses": { "MIT": "" }, "installScripts": {}, "npm": {}, "swift": {}, "cargo": {} }\n',
  });
  const report = await runCheck(check, root, { kind: 'files', files: ['tools/check/allowed-deps.json'] });
  assert.deepEqual(report.findings.map((f) => `${f.rule} ${f.file}`), ['E-09 package.json']);
});

test('[CR-25] approvedBy 只认 user 和 architect；architect 的 ref 要有台账编号；写了 approvedBy 就要有 approvedAt', async () => {
  const entry = (extra: string): string => `{ "licenses": { "MIT": "" }, "installScripts": {}, "npm": { "ws": { "version": "8.18.0", "ref": "${extra}" } } }\n`;
  const cases: [string, string, boolean][] = [
    ['ok-user', entry('08 第 8.6 节", "approvedBy": "user", "approvedAt": "2026-11-12'), true],
    ['ok-architect', entry('台账 C-96；架构师已告知用户", "approvedBy": "architect", "approvedAt": "2026-11-12'), true],
    ['no-ledger', entry('架构师同意", "approvedBy": "architect", "approvedAt": "2026-11-12'), false],
    ['no-date', entry('台账 C-96", "approvedBy": "architect'), false],
    ['bad-by', entry('台账 C-96", "approvedBy": "me", "approvedAt": "2026-11-12'), false],
  ];
  for (const [label, list, ok] of cases) {
    const root = makeTempDir(`allowed-by-${label}`);
    writeFiles(root, {
      'package.json': '{ "name": "@product/root", "workspaces": [], "devDependencies": { "ws": "8.18.0" } }\n',
      'package-lock.json': '{ "packages": { "": {}, "node_modules/ws": { "version": "8.18.0", "resolved": "https://x.test/ws.tgz", "integrity": "sha512-x", "license": "MIT" } } }\n',
      'tools/check/allowed-deps.json': list,
    });
    const report = await runCheck(check, root, { kind: 'all' });
    assert.equal(report.findings.length === 0, ok, `${label}: ${report.findings.map((f) => f.message).join(' | ')}`);
  }
});
