import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../../check/lib/files.js';
import { parsePackageArgs, USAGE } from '../../package/args.js';
import { runPackage, type PackageDeps } from '../../package/main.js';
import { makeTempDir, writeFiles } from '../support.js';

test('参数：--mode 必须写，local 与 release 两个值', () => {
  assert.deepEqual(parsePackageArgs(['--mode', 'local']), { ok: true, args: { mode: 'local', variant: undefined, config: 'packaging/macos/bundle.json', downloadDir: undefined, out: 'out/app', skipVerify: false } });
  const release = parsePackageArgs(['--mode', 'release']);
  assert.ok(release.ok);
  assert.equal(release.args.mode, 'release');
  assert.equal(parsePackageArgs([]).ok, false);
  const beta = parsePackageArgs(['--mode', 'beta']);
  assert.equal(beta.ok, false);
  assert.match(beta.ok ? '' : beta.reason, /local/);
});

test('参数：变体、配置、下载目录、输出目录、跳过 verify', () => {
  const parsed = parsePackageArgs(['--mode', 'local', '--variant', 'h-test', '--config', 'x.json', '--download-dir', 'dl', '--out', 'o', '--skip-verify']);
  assert.deepEqual(parsed, { ok: true, args: { mode: 'local', variant: 'h-test', config: 'x.json', downloadDir: 'dl', out: 'o', skipVerify: true } });
});

test('参数：--skip-verify 只许配 --mode local，其他档带它就报错（用户裁决）', () => {
  const release = parsePackageArgs(['--mode', 'release', '--skip-verify']);
  assert.equal(release.ok, false);
  assert.match(release.ok ? '' : release.reason, /--skip-verify.*--mode local/);
  assert.equal(parsePackageArgs(['--skip-verify', '--mode', 'release']).ok, false);
  assert.equal(parsePackageArgs(['--skip-verify']).ok, false);
  assert.equal(parsePackageArgs(['--mode', 'local', '--skip-verify']).ok, true);
  assert.equal(parsePackageArgs(['--mode', 'release']).ok, true);
});

test('参数：不认识的选项和多余的位置参数都报问题；USAGE 列出每个选项', () => {
  assert.equal(parsePackageArgs(['--mode', 'local', '--nope']).ok, false);
  assert.equal(parsePackageArgs(['--mode', 'local', 'extra']).ok, false);
  for (const option of ['--mode', '--variant', '--config', '--download-dir', '--out', '--skip-verify']) assert.ok(USAGE.includes(option), option);
});

function deps(overrides: Partial<PackageDeps> = {}): { deps: PackageDeps; lines: string[]; calls: string[] } {
  const lines: string[] = [];
  const calls: string[] = [];
  const base: PackageDeps = {
    run: async (command) => {
      calls.push(`run ${path.basename(command)}`);
      return { code: 1, stdout: '', stderr: '不该跑到' };
    },
    verify: async () => {
      calls.push('verify');
      return { ok: true };
    },
    prebuild: async () => ({ ok: true }),
    buildHelper: async () => 'helper-binary',
    packager: async () => {
      calls.push('packager');
      return [];
    },
    log: (line) => void lines.push(line),
  };
  return { deps: { ...base, ...overrides }, lines, calls };
}

function projectWithConfig(): string {
  const root = makeTempDir('main-proj');
  writeFiles(root, {
    'packaging/macos/bundle.json': fs.readFileSync(path.join(repoRoot, 'packaging/macos/bundle.json'), 'utf8'),
    'packaging/macos/toolchain.json': fs.readFileSync(path.join(repoRoot, 'packaging/macos/toolchain.json'), 'utf8'),
    'packaging/node-runtime.json': fs.readFileSync(path.join(repoRoot, 'packaging/node-runtime.json'), 'utf8'),
    'package.json': fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'),
    'node_modules/electron/package.json': fs.readFileSync(path.join(repoRoot, 'node_modules/electron/package.json'), 'utf8'),
    'node_modules/electron/checksums.json': fs.readFileSync(path.join(repoRoot, 'node_modules/electron/checksums.json'), 'utf8'),
  });
  return root;
}

test('runPackage：release 档没做，说明原因，退出码 1，什么都不跑', async () => {
  const d = deps();
  const result = await runPackage({ mode: 'release', variant: undefined, config: 'packaging/macos/bundle.json', downloadDir: undefined, out: 'out/app', skipVerify: false }, repoRoot, {}, d.deps);
  assert.equal(result.exit, 1);
  assert.match(d.lines.join('\n'), /release.*用户.*终端/);
  assert.deepEqual(d.calls, []);
});

test('runPackage：配置不合格，列出问题，退出码 1', async () => {
  const root = makeTempDir('main-badcfg');
  writeFiles(root, { 'packaging/macos/bundle.json': '{}\n' });
  const d = deps();
  const result = await runPackage({ mode: 'local', variant: undefined, config: 'packaging/macos/bundle.json', downloadDir: undefined, out: 'out/app', skipVerify: true }, root, { HOME: '/h' }, d.deps);
  assert.equal(result.exit, 1);
  assert.match(d.lines.join('\n'), /schema/);
});

test('runPackage：变体名不合法，退出码 1', async () => {
  const root = projectWithConfig();
  const d = deps();
  const result = await runPackage({ mode: 'local', variant: 'Bad Name', config: 'packaging/macos/bundle.json', downloadDir: undefined, out: 'out/app', skipVerify: true }, root, { HOME: '/h' }, d.deps);
  assert.equal(result.exit, 1);
  assert.match(d.lines.join('\n'), /variant/);
});

test('runPackage：缺输入时在 verify 之前就一次列全并停下，不动 out/', async () => {
  const root = projectWithConfig();
  const dl = makeTempDir('main-dl');
  const d = deps();
  const result = await runPackage({ mode: 'local', variant: 'h-test', config: 'packaging/macos/bundle.json', downloadDir: dl, out: 'out/app', skipVerify: false }, root, { HOME: '/h' }, d.deps);
  assert.equal(result.exit, 1);
  const text = d.lines.join('\n');
  assert.match(text, /packages\/shell\/src\/main\.ts/);
  assert.match(text, /npm run setup/);
  assert.deepEqual(d.calls, []);
  assert.equal(fs.existsSync(path.join(root, 'out')), false);
});

test('runPackage：Electron 压缩包已在但摘要对不上，停下并说明', async () => {
  const root = projectWithConfig();
  const dl = makeTempDir('main-dl-bad');
  writeFiles(dl, { 'electron-v45.2.3/electron-v45.2.3-darwin-arm64.zip': '不是真的压缩包' });
  const d = deps();
  const result = await runPackage({ mode: 'local', variant: undefined, config: 'packaging/macos/bundle.json', downloadDir: dl, out: 'out/app', skipVerify: true }, root, { HOME: '/h' }, d.deps);
  assert.equal(result.exit, 1);
  assert.match(d.lines.join('\n'), /SHA-256/);
  assert.deepEqual(d.calls, []);
});
