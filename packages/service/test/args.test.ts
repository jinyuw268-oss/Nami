import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { tempDir } from '@product/testkit';
import { parseServiceArgs } from '../src/index.js';
import { DEV_MANIFEST, uiDir } from './required-args.js';

const UI = uiDir('service-args-ui');
const NEED = ['--platform-manifest', DEV_MANIFEST, '--ui-dir', UI];

test('启动参数（08 第 9.3 节）：--data-dir、--platform-manifest、--ui-dir 必填、按当前目录解析，--mode 默认 standalone，--port、--assembly 可选', () => {
  const plain = parseServiceArgs(['--data-dir', 'd', ...NEED], '/w');
  assert.ok(plain.ok);
  assert.deepEqual({ ...plain.args, platform: undefined }, { dataDir: path.resolve('/w', 'd'), mode: 'standalone', uiDir: UI, platform: undefined });
  assert.ok(plain.args.platform.runtime.service.length > 0);
  const full = parseServiceArgs(['--data-dir', '/d', '--mode', 'desktop', '--port', '0', '--assembly', 'a.json', ...NEED], '/w');
  assert.ok(full.ok);
  assert.deepEqual([full.args.mode, full.args.port, full.args.assemblyPath], ['desktop', 0, path.resolve('/w', 'a.json')]);
  for (const argv of [[], ['--mode', 'desktop'], ['--data-dir'], ['--data-dir', '/d', '--mode', 'server'], ['--data-dir', '/d', '--port', '70000'],
    ['--data-dir', '/d', '--port', '-1'], ['--data-dir', '/d', '--data-dir', '/e'], ['--data-dir', '/d', '--listen', '0.0.0.0'], ['--data-dir', '/d', '--inspect']]) {
    assert.equal(parseServiceArgs([...argv, ...NEED], '/w').ok, false, argv.join(' '));
  }
});

test('[Z-388][P1-13-4] 缺 --platform-manifest 或 --ui-dir：按参数不对报，说缺哪一个', () => {
  const noManifest = parseServiceArgs(['--data-dir', '/d', '--ui-dir', UI], '/w');
  assert.ok(!noManifest.ok && noManifest.problem.includes('缺 --platform-manifest'));
  const noUi = parseServiceArgs(['--data-dir', '/d', '--platform-manifest', DEV_MANIFEST], '/w');
  assert.ok(!noUi.ok && noUi.problem.includes('缺 --ui-dir'));
});

test('--platform-manifest：读不出、校验不过都按参数不对报', () => {
  const dir = tempDir('service-args');
  const bad = path.join(dir, 'platform.json');
  fs.writeFileSync(bad, '{"format":1}');
  const invalid = parseServiceArgs(['--data-dir', '/d', '--ui-dir', UI, '--platform-manifest', bad], '/w');
  assert.ok(!invalid.ok && invalid.problem.includes('校验不过'));
  const missing = parseServiceArgs(['--data-dir', '/d', '--ui-dir', UI, '--platform-manifest', path.join(dir, 'none.json')], '/w');
  assert.ok(!missing.ok && missing.problem.includes('读不出'));
});

test('[Z-391] --ui-dir：按当前目录解析；不在、不是目录都按参数不对报', () => {
  const dir = tempDir('service-ui-dir');
  const ok = parseServiceArgs(['--data-dir', '/d', '--platform-manifest', DEV_MANIFEST, '--ui-dir', path.basename(dir)], path.dirname(dir));
  assert.ok(ok.ok);
  assert.equal(ok.args.uiDir, dir);
  const file = path.join(dir, 'index.html');
  fs.writeFileSync(file, '<!doctype html>');
  const notDir = parseServiceArgs(['--data-dir', '/d', '--platform-manifest', DEV_MANIFEST, '--ui-dir', file], '/w');
  assert.ok(!notDir.ok && notDir.problem.includes('不是目录'));
  const missing = parseServiceArgs(['--data-dir', '/d', '--platform-manifest', DEV_MANIFEST, '--ui-dir', path.join(dir, 'none')], '/w');
  assert.ok(!missing.ok && missing.problem.includes('不在'));
});
