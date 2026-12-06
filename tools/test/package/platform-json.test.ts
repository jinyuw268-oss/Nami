import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseJson, platformManifest, type PlatformManifest } from '@product/protocol';
import { repoRoot } from '../../check/lib/files.js';
import { loadBundleConfig } from '../../package/config.js';

function manifest(): PlatformManifest {
  const text = fs.readFileSync(path.join(repoRoot, 'packaging', 'macos', 'platform.json'), 'utf8');
  const checked = parseJson(text, platformManifest);
  assert.ok(checked.ok, JSON.stringify(checked.ok ? [] : checked.issues));
  return checked.value;
}

test('[06b-9] packaging/macos/platform.json：过 protocol 的平台清单校验，几处取值照 06b 第 9 节', () => {
  const value = manifest();
  assert.equal(value.os.family, 'macos');
  assert.deepEqual(value.shell.args, ['-c']);
  assert.deepEqual(value.lan?.bonjourNameCommand?.slice(1), ['--get', 'LocalHostName']);
  assert.equal(value.sandbox.loopback, 'proxy_only');
  assert.deepEqual(value.sandbox.detection, ['os_error', 'os_log', 'inferred']);
  assert.equal(value.policy.commandRules.length, 25);
  assert.ok(!('pluginPass' in value.env), 'env.pluginPass 已按 06b 第 9 节删掉');
});

test('[06b-9][11-9.2] platform.json 里的程序位置与打包配置的应用包布局一致', () => {
  const value = manifest();
  const loaded = loadBundleConfig(repoRoot);
  assert.ok(loaded.ok, JSON.stringify(loaded));
  const layout = loaded.config.layout;
  assert.equal(value.helper.executable, layout.helper);
  assert.equal(value.runtime.node, layout.node);
  assert.equal(path.posix.dirname(value.runtime.service), layout.service);
});
