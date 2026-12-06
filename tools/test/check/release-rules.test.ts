import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseReleaseArgs } from '../../check/release.js';
import { check, fixture, runner } from './lib/release-fixture.js';
import { makeTempDir, writeFiles } from '../support.js';

test('[SR-78] 熔断位：local 档按配置核对（CliInspect 开），release 档三个全关', async () => {
  const f = fixture();
  assert.deepEqual((await check(f)).findings, []);
  const release = await check(f, { mode: 'release' });
  assert.ok(release.findings.some((item) => item.rule === 'SR-78' && /EnableNodeCliInspectArguments/.test(item.message)));
  const wrong = await check(fixture({}, [0x31, 0x30, 0x30, 0x31, 0x30, 0x30, 0x30, 0x31, 0x31]));
  const text = wrong.findings.filter((item) => item.rule === 'SR-78').map((item) => item.message).join('\n');
  assert.match(text, /RunAsNode/);
  assert.doesNotMatch(text, /EnableNodeCliInspectArguments/);
});

test('[11-9.2] 布局：缺的项各报一条（含辅助程序：F2 的辅助程序已进包，不再豁免）；Info.plist 缺本地网络说明；包里有浏览器', async () => {
  const f = fixture({ 'Contents/Resources/ms-playwright/chromium/x': 'b', 'Contents/Resources/Chrome for Testing.app/x': 'b' });
  fs.rmSync(path.join(f.app, 'Contents/Resources/ui'), { recursive: true });
  fs.rmSync(path.join(f.app, 'Contents/Resources/platform.json'));
  fs.rmSync(path.join(f.app, 'Contents/Helpers/product-helper'));
  const report = await check(f, { run: runner({ plist: {} }) });
  const layout = report.findings.filter((item) => item.rule === 'REL-LAYOUT');
  const text = layout.map((item) => `${item.file} ${item.message}`).join('\n');
  assert.match(text, /Contents\/Resources\/ui/);
  assert.match(text, /Contents\/Resources\/platform\.json/);
  assert.match(text, /NSLocalNetworkUsageDescription/);
  assert.match(text, /ms-playwright/);
  assert.match(text, /Chrome for Testing/);
  assert.match(text, /Contents\/Helpers\/product-helper/);
});

test('[11-9.4] 签名：local 档 codesign --verify 不过就报；release 档不核对', async () => {
  const f = fixture();
  const bad = await check(f, { run: runner({ verify: 1 }) });
  assert.ok(bad.findings.some((item) => item.rule === 'REL-SIGN' && /code object is not signed/.test(item.message)));
  const calls: string[] = [];
  const release = await check(fixture({}, [0x30, 0x30, 0x30, 0x30, 0x30, 0x30, 0x30, 0x31, 0x31]), { mode: 'release', run: runner({ verify: 1 }, calls) });
  assert.equal(release.findings.some((item) => item.rule === 'REL-SIGN'), false);
  assert.equal(calls.some((call) => call.startsWith('codesign')), false);
});

test('parseReleaseArgs：--report 读 build-info.json 找应用、清单目录与档位；--app、--metafiles、--mode 可覆盖；其余参数交给共用的解析', () => {
  const root = makeTempDir('release-args');
  writeFiles(root, { 'out/app/build-info.json': JSON.stringify({ app: 'Product.app', metafiles: 'metafiles', mode: 'local' }) });
  const report = path.join(root, 'out', 'app', 'build-info.json');
  const parsed = parseReleaseArgs(['--report', report, '--json', 'x.json', '--root', root]);
  assert.ok(parsed.ok, parsed.ok ? '' : parsed.reason);
  assert.equal(parsed.app, path.join(root, 'out', 'app', 'Product.app'));
  assert.equal(parsed.metafiles, path.join(root, 'out', 'app', 'metafiles'));
  assert.equal(parsed.mode, 'local');
  assert.deepEqual(parsed.rest, ['--json', 'x.json', '--root', root]);
  const over = parseReleaseArgs(['--report', report, '--app', '/x/Other.app', '--metafiles', '/x/meta', '--mode', 'release']);
  assert.ok(over.ok);
  assert.equal(over.app, '/x/Other.app');
  assert.equal(over.metafiles, '/x/meta');
  assert.equal(over.mode, 'release');
});

test('parseReleaseArgs：缺应用或档位、档位不认识、build-info 读不了，都报问题', () => {
  assert.equal(parseReleaseArgs([]).ok, false);
  assert.equal(parseReleaseArgs(['--app', '/x/A.app']).ok, false);
  assert.equal(parseReleaseArgs(['--app', '/x/A.app', '--mode', 'beta']).ok, false);
  assert.equal(parseReleaseArgs(['--report', '/不存在/build-info.json']).ok, false);
});
