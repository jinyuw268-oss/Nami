import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseJson, platformManifest, type PlatformManifest } from '@product/protocol';
import { repoRoot } from '../../check/lib/files.js';
import { DEV_SERVICE_OUTFILE } from '../../dev-shell.js';
import { loadBundleConfig } from '../../package/config.js';
import { platformPathProblems } from '../../package/platform-paths.js';

// List of platforms developed: dev:service, dev:shell It's...platform-manifest Use it.
// And for packing.platform.json Only three different "where the program is" must be the same for the rest of the field.

function load(name: string): PlatformManifest {
  const text = fs.readFileSync(path.join(repoRoot, 'packaging', 'macos', name), 'utf8');
  const checked = parseJson(text, platformManifest);
  assert.ok(checked.ok, JSON.stringify(checked.ok ? [] : checked.issues));
  return checked.value;
}

function withoutPlaces(value: PlatformManifest): unknown {
  const { runtime, helper, ...rest } = value;
  const { executable, ...helperRest } = helper;
  assert.ok(runtime.node !== '' && executable !== '');
  return { ...rest, helper: helperRest };
}

test('[Z-381][Z-399] platform.dev.json：过 protocol 的平台清单校验，除程序位置三处外与打包用的 platform.json 完全一致', () => {
  assert.deepEqual(withoutPlaces(load('platform.dev.json')), withoutPlaces(load('platform.json')));
});

test('[Z-381][Z-399][Z-486] platform.dev.json：工具链的 Node 写绝对路径；本机服务入口是 dev:shell 打出的那一份，辅助程序在 out/dev/ 里（都相对应用根，即仓库根）', () => {
  const dev = load('platform.dev.json');
  assert.ok(path.isAbsolute(dev.runtime.node), 'Node 取工具链里的那份（11 第 1.1 节），写绝对路径');
  assert.match(dev.runtime.node, /node-v26\.13\.0-darwin-arm64[\\/]bin[\\/]node$/);
  assert.equal(dev.runtime.service, 'out/dev-shell/service/service.mjs');
  assert.equal(dev.helper.executable, 'out/dev/product-helper');
  assert.equal(path.resolve(repoRoot, dev.runtime.service), path.resolve(repoRoot, DEV_SERVICE_OUTFILE));
});

test('[Z-381] 开发清单不能当打包清单用：路径检查对它报 runtime.node、runtime.service、helper.executable', () => {
  const loaded = loadBundleConfig(repoRoot);
  assert.ok(loaded.ok, JSON.stringify(loaded));
  const problems = platformPathProblems(load('platform.dev.json'), loaded.config.layout);
  for (const field of ['runtime.node', 'runtime.service', 'helper.executable']) {
    assert.ok(problems.some((line) => line.includes(field)), `没报 ${field}`);
  }
});

test('[Z-399] 开发清单里的 runtime.service 与打包配置里 service 包的产物同名（只是换了目录）', () => {
  const loaded = loadBundleConfig(repoRoot);
  assert.ok(loaded.ok, JSON.stringify(loaded));
  const service = loaded.config.bundles.find((bundle) => bundle.name === 'service');
  assert.ok(service !== undefined, 'bundle.json 的 bundles 里没有 service');
  assert.equal(path.posix.basename(load('platform.dev.json').runtime.service), path.posix.basename(service.outfile));
});
