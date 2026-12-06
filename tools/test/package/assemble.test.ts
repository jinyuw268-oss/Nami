import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../../check/lib/files.js';
import { appNames, loadBundleConfig, type BundleConfig } from '../../package/config.js';
import { assemble, packagerOptions, writeEntitlementFiles, type PackagerFn, type PackagerOptions } from '../../package/assemble.js';
import { readFuseStates } from '../../package/fuses.js';
import { makeTempDir, writeFiles } from '../support.js';

function realConfig(): BundleConfig {
  const loaded = loadBundleConfig(repoRoot);
  assert.ok(loaded.ok, JSON.stringify(loaded));
  return loaded.config;
}

const SENTINEL = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX';

function framework(app: string): string {
  const file = path.join(app, 'Contents', 'Frameworks', 'Electron Framework.framework', 'Electron Framework');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // RunAsNode, EnableCookieEncryption, EnableNodeOptionsEnvironmentVariable, EnableNodeCliInspectArguments,...(Electron (Default value)
  fs.writeFileSync(file, Buffer.concat([Buffer.from('head'), Buffer.from(SENTINEL), Buffer.from([1, 9, 0x31, 0x30, 0x31, 0x31, 0x30, 0x30, 0x30, 0x31, 0x31]), Buffer.from('tail')]));
  return file;
}

function stageWith(...names: string[]): string {
  const stage = makeTempDir('assemble-stage');
  for (const name of names) writeFiles(stage, { [name === 'platform.json' ? name : `${name}/x`]: 'x' });
  writeFiles(stage, { 'app/main.js': '' });
  return stage;
}

function input(over: { stageDir?: string; out?: string; config?: BundleConfig } = {}): Parameters<typeof packagerOptions>[0] {
  const names = appNames(over.config ?? realConfig(), 'h-test');
  assert.ok(names.ok);
  return {
    config: over.config ?? realConfig(),
    names: names.names,
    stageDir: over.stageDir ?? stageWith('node', 'ui'),
    packagerOut: over.out ?? path.join(makeTempDir('assemble-out'), 'packager'),
    electronVersion: '45.2.3',
    electronZipDir: '/zips',
    privateTmp: '/private-tmp',
    macosMinimum: '14.0',
    entitlementFiles: { app: '/e/a.plist', electronHelpers: '/e/h.plist', node: '/e/n.plist', helper: '/e/p.plist' },
    afterCopyExtraResources: [],
  };
}

test('packagerOptions：不用 asar、只出 arm64、不 prune、覆盖旧产物，名字版本标识来自配置', () => {
  const options = packagerOptions(input());
  assert.equal(options.asar, false);
  assert.equal(options.prune, false);
  assert.equal(options.overwrite, true);
  assert.equal(options.platform, 'darwin');
  assert.equal(options.arch, 'arm64');
  assert.equal(options.name, 'Product-h-test');
  assert.equal(options.appBundleId, 'com.example.product.h-test');
  assert.equal(options.appVersion, '0.0.0');
  assert.equal(options.appCategoryType, 'public.app-category.developer-tools');
  assert.equal(options.electronVersion, '45.2.3');
  assert.equal(options.electronZipDir, '/zips');
  assert.equal(options.tmpdir, '/private-tmp');
});

test('packagerOptions：外壳目录是 <暂存>/app，额外资源只列暂存里有的那几项', () => {
  const stage = stageWith('node', 'ui', 'licenses', 'platform.json');
  const options = packagerOptions(input({ stageDir: stage }));
  assert.equal(options.dir, path.join(stage, 'app'));
  assert.deepEqual([...options.extraResource].sort(), ['licenses', 'node', 'platform.json', 'ui'].map((name) => path.join(stage, name)).sort());
});

test('packagerOptions：Info.plist 带最低系统版本与本地网络说明（11 第 3.3 节）', () => {
  const options = packagerOptions(input());
  assert.deepEqual(options.extendInfo, { LSMinimumSystemVersion: '14.0', NSLocalNetworkUsageDescription: realConfig().app.localNetworkUsage });
});

test('packagerOptions：签名参数用临时签名，各角色的 entitlements 文件取传进来的', () => {
  const options = packagerOptions(input());
  assert.equal(options.osxSign.identity, '-');
  assert.equal(options.osxSign.optionsForFile('/x/Product-h-test.app/Contents/Resources/node/bin/node').entitlements, '/e/n.plist');
});

test('writeEntitlementFiles：每个角色一个 plist，内容与配置一致', () => {
  const dir = makeTempDir('ents');
  const files = writeEntitlementFiles(dir, realConfig());
  assert.deepEqual(Object.keys(files).sort(), ['app', 'electronHelpers', 'helper', 'node']);
  assert.match(fs.readFileSync(files.node, 'utf8'), /allow-jit/);
  assert.doesNotMatch(fs.readFileSync(files.node, 'utf8'), /disable-library-validation/);
  assert.match(fs.readFileSync(files.app, 'utf8'), /disable-library-validation/);
  assert.equal(fs.readFileSync(files.helper, 'utf8').includes('<key>'), false);
});

// A fake.packager: Like real out Below dir>/ 'name'.app And then we'll get the hooks after the extras, then we'll get the signatures.optionsForFile.
function fakePackager(calls: PackagerOptions[], events: string[]): PackagerFn {
  return async (options) => {
    calls.push(options);
    const buildPath = path.join(options.out, 'Product-h-test-darwin-arm64');
    const app = path.join(buildPath, `${options.name}.app`);
    framework(app);
    for (const hook of options.afterCopyExtraResources) await hook({ buildPath });
    events.push('hooks-done');
    options.osxSign.optionsForFile(path.join(app, 'Contents', 'MacOS', options.name));
    events.push('signed');
    return [buildPath];
  };
}

test('assemble：熔断位在签名之前改好，成品挪到指定位置，包名取自配置', async () => {
  const calls: PackagerOptions[] = [];
  const events: string[] = [];
  const outDir = makeTempDir('assemble-final');
  const base = input({ out: path.join(outDir, 'packager') });
  const result = await assemble({ ...base, finalDir: outDir, mode: 'local' }, fakePackager(calls, events));
  assert.ok(result.ok, result.ok ? '' : result.reason);
  assert.deepEqual(events, ['hooks-done', 'signed']);
  assert.equal(result.app, path.join(outDir, 'Product-h-test.app'));
  assert.equal(fs.existsSync(path.join(outDir, 'packager')), false);
  const states = await readFuseStates(path.join(result.app, 'Contents', 'Frameworks', 'Electron Framework.framework', 'Electron Framework'));
  assert.ok(states.ok);
  assert.equal(states.states['RunAsNode'], 'disabled');
  assert.equal(states.states['EnableNodeOptionsEnvironmentVariable'], 'disabled');
  assert.equal(states.states['EnableNodeCliInspectArguments'], 'enabled');
  assert.equal(result.fuses.before['RunAsNode'], 'enabled');
  assert.equal(result.fuses.after['RunAsNode'], 'disabled');
});

test('assemble：packager 抛错，返回问题，不抛异常', async () => {
  const outDir = makeTempDir('assemble-throw');
  const result = await assemble({ ...input({ out: path.join(outDir, 'packager') }), finalDir: outDir, mode: 'local' }, async () => {
    throw new Error('签名失败了');
  });
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.reason, /签名失败了/);
});

test('assemble：熔断位改不了（位数对不上）就让 packager 停下来，不出包', async () => {
  const outDir = makeTempDir('assemble-badfuse');
  const base = input({ out: path.join(outDir, 'packager') });
  const result = await assemble({ ...base, finalDir: outDir, mode: 'local' }, async (options) => {
    const buildPath = path.join(options.out, 'b');
    const app = path.join(buildPath, `${options.name}.app`);
    const file = framework(app);
    fs.writeFileSync(file, Buffer.concat([Buffer.from(SENTINEL), Buffer.from([1, 4, 0x31, 0x30, 0x31, 0x31])]));
    for (const hook of options.afterCopyExtraResources) await hook({ buildPath });
    return [buildPath];
  });
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.reason, /熔断位/);
  assert.equal(fs.existsSync(path.join(outDir, 'Product-h-test.app')), false);
});

test('assemble：packager 没返回产物目录，返回问题', async () => {
  const outDir = makeTempDir('assemble-empty');
  const result = await assemble({ ...input({ out: path.join(outDir, 'packager') }), finalDir: outDir, mode: 'local' }, async () => []);
  assert.equal(result.ok, false);
});
