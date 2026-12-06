import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseJson, platformManifest, type PlatformManifest } from '@product/protocol';
import { repoRoot } from '../../check/lib/files.js';
import { loadBundleConfig, type BundleConfig } from '../../package/config.js';
import { checkPlatformManifest, platformPathProblems } from '../../package/platform-paths.js';
import { runPackage, type PackageDeps } from '../../package/main.js';
import { copyResources } from '../../package/stage.js';
import { makeTempDir, writeFiles } from '../support.js';

// 11 Section 9.3 Step 5: The list of platforms for packing indicates that the path to the application package is only relative to the package catalogue, and the absolute path pack fails.
// What's the matter?runtime.node, runtime.service, helper.executable Three "relative application root" fields (in the 06b Section 9;
// shell.program, sandbox The lists, for example, are the locations of the system itself (/bin/zsh,/System It's an absolute path, not here.

// The absolute path is set.out/tmp/Down (%1)CR-15: Check to see if "is it absolute" and write it anywhere.
const ABS = makeTempDir('abs');
function abs(...parts: string[]): string {
  return path.join(ABS, ...parts);
}

const REAL_TEXT = fs.readFileSync(path.join(repoRoot, 'packaging', 'macos', 'platform.json'), 'utf8');

function config(): BundleConfig {
  const loaded = loadBundleConfig(repoRoot);
  assert.ok(loaded.ok, JSON.stringify(loaded));
  return loaded.config;
}

function manifest(change: (draft: PlatformManifest) => void = () => undefined): PlatformManifest {
  const checked = parseJson(REAL_TEXT, platformManifest);
  assert.ok(checked.ok);
  const draft: PlatformManifest = structuredClone(checked.value);
  change(draft);
  return draft;
}

test('F 交的 packaging/macos/platform.json：没有路径问题', () => {
  assert.deepEqual(platformPathProblems(manifest(), config().layout), []);
});

test('绝对路径：三个字段各自写成绝对路径都报，说明字段名和写的值', () => {
  const dev = abs('toolchain', 'node-v26.13.0', 'bin', 'node');
  const node = platformPathProblems(manifest((m) => { m.runtime.node = dev; }), config().layout);
  assert.equal(node.length > 0, true);
  assert.match(node[0] ?? '', /runtime\.node/);
  assert.match(node[0] ?? '', /绝对路径/);
  assert.ok((node[0] ?? '').includes(dev));
  const service = platformPathProblems(manifest((m) => { m.runtime.service = abs('tree', 'service', 'service.mjs'); }), config().layout);
  assert.match(service[0] ?? '', /runtime\.service/);
  const helper = platformPathProblems(manifest((m) => { m.helper.executable = abs('X.app', 'Contents', 'Helpers', 'product-helper'); }), config().layout);
  assert.match(helper[0] ?? '', /helper\.executable/);
});

test('绝对路径的各种写法：斜杠开头、~、盘符、反斜杠开头（UNC）、带协议的网址；../ 跳出应用包也不许', () => {
  const layout = config().layout;
  // The latter are written in other systems, given in a spelling (only string, not as a file).
  const tilde = [String.fromCharCode(0x7e), 'node'].join('/');
  const drive = ['C', ':\\', 'node', '\\', 'node.exe'].join('');
  const driveSlash = ['c', ':/', 'node/node.exe'].join('');
  const unc = ['\\', '\\', 'server', '\\', 'share'].join('');
  const url = ['file', ':///', 'x/node'].join('');
  for (const bad of [abs('bin', 'node'), tilde, drive, driveSlash, unc, url]) {
    const problems = platformPathProblems(manifest((m) => { m.runtime.node = bad; }), layout);
    assert.ok(problems.some((line) => line.includes('runtime.node') && line.includes('绝对路径')), `没按绝对路径报：${bad}`);
  }
  for (const escaping of ['Contents/../../node', '../node']) {
    const [first] = platformPathProblems(manifest((m) => { m.runtime.node = escaping; }), layout);
    assert.match(first ?? '', /跳出应用包/, `${escaping} 要说明是跳出应用包`);
  }
});

test('只管这三个字段：shell.program、sandbox 各清单里的系统位置写成绝对路径是对的，不报', () => {
  const problems = platformPathProblems(manifest((m) => {
    m.shell.program = abs('zsh');
    m.sandbox.runtimeReadRoots = [abs('system'), abs('lib')];
  }), config().layout);
  assert.deepEqual(problems, []);
});

test('相对路径要和打包配置的应用包布局一致：写偏了（node、service、helper 各自）也报', () => {
  const layout = config().layout;
  assert.ok(platformPathProblems(manifest((m) => { m.runtime.node = 'Contents/Resources/node/node'; }), layout).some((line) => line.includes('runtime.node')));
  assert.ok(platformPathProblems(manifest((m) => { m.runtime.service = 'Contents/Resources/svc/service.mjs'; }), layout).some((line) => line.includes('runtime.service')));
  assert.ok(platformPathProblems(manifest((m) => { m.helper.executable = 'Contents/Helpers/other'; }), layout).some((line) => line.includes('helper.executable')));
});

// - Documentation level: copies The list of platforms in which--

function project(platformText: string | undefined): string {
  const root = makeTempDir('platform-proj');
  writeFiles(root, platformText === undefined ? {} : { 'packaging/macos/platform.json': platformText });
  return root;
}

test('checkPlatformManifest：好的清单通过；绝对路径、读不出、校验不过各给一句话；文件不在不在这里管（拷贝时报必需项缺）', () => {
  const cfg = config();
  assert.deepEqual(checkPlatformManifest(project(REAL_TEXT), cfg), { ok: true });
  const absolute = checkPlatformManifest(project(REAL_TEXT.replace('Contents/Resources/node/bin/node', abs('opt', 'node'))), cfg);
  assert.equal(absolute.ok, false);
  assert.match(absolute.ok ? '' : absolute.reason, /绝对路径/);
  assert.match(absolute.ok ? '' : absolute.reason, /packaging\/macos\/platform\.json/);
  const broken = checkPlatformManifest(project('{ 不是 json'), cfg);
  assert.equal(broken.ok, false);
  const invalid = checkPlatformManifest(project('{"manifestVersion":1}'), cfg);
  assert.equal(invalid.ok, false);
  assert.match(invalid.ok ? '' : invalid.reason, /校验/);
  assert.deepEqual(checkPlatformManifest(project(undefined), cfg), { ok: true });
});

test('copyResources：平台清单里有绝对路径就失败，暂存目录里不留这份清单', () => {
  const cfg = { ...config(), copies: [{ from: 'packaging/macos/platform.json', to: 'platform.json', required: true }] };
  const bad = project(REAL_TEXT.replace('Contents/Resources/service/service.mjs', abs('dev', 'service.mjs')));
  const stage = path.join(bad, 'stage');
  const refused = copyResources({ root: bad, config: cfg, stageDir: stage });
  assert.equal(refused.ok, false);
  assert.match(refused.ok ? '' : refused.reason, /runtime\.service/);
  assert.equal(fs.existsSync(path.join(stage, 'platform.json')), false);
  const good = project(REAL_TEXT);
  const accepted = copyResources({ root: good, config: cfg, stageDir: path.join(good, 'stage') });
  assert.deepEqual(accepted, { ok: true, copied: ['platform.json'], skipped: [] });
  assert.equal(fs.readFileSync(path.join(good, 'stage', 'platform.json'), 'utf8'), REAL_TEXT);
});

test('runPackage：平台清单里有绝对路径，在 verify 之前就失败，一行说明，什么都不跑', async () => {
  const root = makeTempDir('main-proj-abs');
  for (const file of ['packaging/macos/bundle.json', 'packaging/macos/toolchain.json', 'packaging/node-runtime.json', 'package.json', 'node_modules/electron/package.json', 'node_modules/electron/checksums.json']) {
    writeFiles(root, { [file]: fs.readFileSync(path.join(repoRoot, file), 'utf8') });
  }
  writeFiles(root, { 'packaging/macos/platform.json': REAL_TEXT.replace('Contents/Resources/node/bin/node', abs('toolchain', 'bin', 'node')) });
  const lines: string[] = [];
  const calls: string[] = [];
  const deps: PackageDeps = {
    run: async () => { calls.push('run'); return { code: 1, stdout: '', stderr: '' }; },
    verify: async () => { calls.push('verify'); return { ok: true }; },
    prebuild: async () => { calls.push('prebuild'); return { ok: true }; },
    buildHelper: async () => 'helper-binary',
    packager: async () => { calls.push('packager'); return []; },
    log: (line) => void lines.push(line),
  };
  const result = await runPackage({ mode: 'local', variant: undefined, config: 'packaging/macos/bundle.json', downloadDir: makeTempDir('main-dl-abs'), out: 'out/app', skipVerify: false }, root, { HOME: '/h' }, deps);
  assert.equal(result.exit, 1);
  assert.match(lines.join('\n'), /绝对路径/);
  assert.match(lines.join('\n'), /runtime\.node/);
  assert.deepEqual(calls, []);
  assert.equal(fs.existsSync(path.join(root, 'out')), false);
});
