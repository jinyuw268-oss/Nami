import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BODY43, DEVICE_TOKEN, FAKE, PEM, PLATFORM_TEXT, PREFIX, check, fixture, where } from './lib/release-fixture.js';
import { build } from 'esbuild';
import { listFiles, repoRoot } from '../../check/lib/files.js';
import { readJsonFile } from '../../check/lib/json.js';
import { runCheck } from '../../check/lib/run.js';
import { makeReleaseCheck } from '../../check/release.js';
import { makeTempDir, writeFiles } from '../support.js';
import { options } from './lib/release-fixture.js';

// The absolute path is set.out/tmp/Down (%1)CR-15).
function makeAbs(): string {
  return makeTempDir('abs');
}

test('[SR-82] 通过：布局齐、熔断位对、没有密钥和测试替身、签名通过；汇总写体积、文件数、清单条数', async () => {
  const report = await check(fixture());
  assert.deepEqual(report.findings, []);
  assert.equal(report.result, 'pass');
  assert.equal(report.summary?.['mode'], 'local');
  assert.equal(report.summary?.['testOnlyEntries'], 0);
  assert.ok(Number(report.summary?.['files']) >= 8);
  assert.ok(Number(report.summary?.['bytes']) > 0);
});

test('[CR-14] 密钥：Resources 里的文本、Helpers 里的文本、Info.plist 都扫；假密钥也算；附带的 Node 和框架不扫内容；报位置不复述内容', async () => {
  const f = fixture({
    'Contents/Resources/ui/app.js': `x\nconst t = '${DEVICE_TOKEN}';\n`,
    'Contents/Helpers/product-helper': `${PEM}\n`,
    'Contents/Resources/service/main.js': `const k = '${FAKE}';\n`,
    'Contents/Resources/node/LICENSE-extra': `${DEVICE_TOKEN}\n`,
    'Contents/Frameworks/Electron Framework.framework/notes.txt': `${DEVICE_TOKEN}\n`,
  });
  const report = await check(f);
  assert.deepEqual(where(report).filter((line) => line.startsWith('CR-14')), [
    'CR-14 Contents/Helpers/product-helper',
    'CR-14 Contents/Resources/service/main.js',
    'CR-14 Contents/Resources/ui/app.js',
  ]);
  const uiFinding = report.findings.find((item) => item.file.endsWith('ui/app.js'));
  assert.equal(uiFinding?.line, 2);
  for (const item of report.findings) assert.ok(!item.message.includes(BODY43));
});

test('[CR-14] 密钥文件：.env、.pem、.p12、.key、id_rsa*、id_ed25519* 在包里任何位置都报', async () => {
  const names = ['Contents/Resources/ui/.env', 'Contents/Resources/a.pem', 'Contents/Frameworks/b.p12', 'Contents/Resources/c.key', 'Contents/Resources/id_rsa', 'Contents/Resources/id_ed25519.pub'];
  const f = fixture(Object.fromEntries(names.map((name) => [name, 'x'])));
  const report = await check(f);
  assert.deepEqual(where(report).sort(), names.map((name) => `CR-14 ${name}`).sort());
});

test('[SR-82] 第一道：输入清单里有 packages/testkit/ 或 tools/ 的文件就报，没有输入清单也报', async () => {
  const f = fixture();
  writeFiles(f.metafiles, { 'extra.json': JSON.stringify({ inputs: { 'packages/testkit/src/fault-proxy.ts': {}, 'tools/dist/x.js': {}, 'packages/toolsbox/a.ts': {} } }) });
  const bad = await check(f);
  assert.deepEqual(bad.findings.map((item) => item.message.match(/packages\/testkit\/src\/fault-proxy\.ts|tools\/dist\/x\.js|toolsbox/)?.[0]).sort(), ['packages/testkit/src/fault-proxy.ts', 'tools/dist/x.js']);
  const none = await check(fixture(), { metafiles: path.join(f.root, 'out', 'no-such') });
  assert.ok(none.findings.some((item) => item.rule === 'SR-82' && /输入清单/.test(item.message)));
  const empty = fixture();
  fs.rmSync(path.join(empty.metafiles, 'shell.json'));
  assert.ok((await check(empty)).findings.some((item) => /输入清单/.test(item.message)));
});

test('[SR-82] 第二道：包里任何文件出现测试专用前缀就报（二进制文件也搜）', async () => {
  const f = fixture({ 'Contents/Resources/service/replay.js': `const mode = '${PREFIX}replay';\n`, 'Contents/Resources/node/bin/other': Buffer.from(`\0\0${PREFIX}x\0`) });
  const report = await check(f);
  assert.deepEqual(where(report).filter((line) => line.startsWith('SR-82')).sort(), ['SR-82 Contents/Resources/node/bin/other', 'SR-82 Contents/Resources/service/replay.js']);
});

test('[SR-82] 第二道：test-only.json 里的源文件各要有一个顶层调用里带该前缀的字面量，条数进汇总', async () => {
  const f = fixture();
  writeFiles(f.root, {
    'tools/check/test-only.json': JSON.stringify({ files: ['packages/testkit/src/good.ts', 'packages/testkit/src/nocall.ts', 'packages/testkit/src/nested.ts', 'packages/testkit/src/gone.ts'] }),
    'packages/testkit/src/good.ts': `markTestOnly('${PREFIX}replay-server');\nexport const x = 1;\n`,
    'packages/testkit/src/nocall.ts': `export const label = '${PREFIX}fault-proxy';\n`,
    'packages/testkit/src/nested.ts': `export function f(): void {\n  markTestOnly('${PREFIX}control');\n}\n`,
  });
  const report = await check(f);
  assert.equal(report.summary?.['testOnlyEntries'], 4);
  assert.deepEqual(report.findings.map((item) => item.file).sort(), ['packages/testkit/src/gone.ts', 'packages/testkit/src/nested.ts', 'packages/testkit/src/nocall.ts']);
});

test('[SR-82] 符号链接（框架里的 Versions/Current 之类）不跟、不读：指向目录的链接不让检查报错，链接指向的文件不重复计', async () => {
  const f = fixture({ 'Contents/Frameworks/X.framework/Versions/A/lib': 'lib\n' });
  const versions = path.join(f.app, 'Contents/Frameworks/X.framework/Versions');
  fs.symlinkSync('A', path.join(versions, 'Current'));
  fs.symlinkSync(path.join('..', 'Resources', 'ui', 'index.html'), path.join(f.app, 'Contents/Frameworks/link.html'));
  const report = await check(f);
  assert.equal(report.result, 'pass', report.error ?? JSON.stringify(report.findings));
  assert.equal(report.summary?.['files'], 10);
});

// - Platform list (one stop at the time of packing, re-checking the finished product; only three fields with relative root) - -

const PLATFORM_FILE = 'Contents/Resources/platform.json';

test('[Z-399] 平台清单：好的清单没有问题；shell.program 之类写系统位置的绝对路径不算', async () => {
  const report = await check(fixture());
  assert.deepEqual(where(report).filter((line) => line.startsWith('REL-PLATFORM')), []);
  assert.ok(PLATFORM_TEXT.includes('/bin/zsh'), '真清单里本来就有系统位置的绝对路径');
});

test('[Z-399] 平台清单：三个字段里写了绝对路径就报，说明字段和值', async () => {
  const dev = path.join(makeAbs(), 'node-26', 'bin', 'node');
  const f = fixture({ [PLATFORM_FILE]: PLATFORM_TEXT.replace('Contents/Resources/node/bin/node', dev) });
  const report = await check(f);
  const hits = report.findings.filter((item) => item.rule === 'REL-PLATFORM');
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.file, PLATFORM_FILE);
  assert.match(hits[0]?.message ?? '', /runtime\.node/);
  assert.match(hits[0]?.message ?? '', /绝对路径/);
  assert.equal(report.result, 'fail');
});

test('[Z-399] 平台清单：runtime.service、helper.executable 各自写成绝对路径也报；与布局对不上的也报', async () => {
  const abs = makeAbs();
  const service = await check(fixture({ [PLATFORM_FILE]: PLATFORM_TEXT.replace('Contents/Resources/service/service.mjs', path.join(abs, 'service.mjs')) }));
  assert.match(service.findings.find((item) => item.rule === 'REL-PLATFORM')?.message ?? '', /runtime\.service/);
  const helper = await check(fixture({ [PLATFORM_FILE]: PLATFORM_TEXT.replace('Contents/Helpers/product-helper', path.join(abs, 'product-helper')) }));
  assert.match(helper.findings.find((item) => item.rule === 'REL-PLATFORM')?.message ?? '', /helper\.executable/);
  const off = await check(fixture({ [PLATFORM_FILE]: PLATFORM_TEXT.replace('Contents/Resources/node/bin/node', 'Contents/Resources/node/node') }));
  assert.match(off.findings.find((item) => item.rule === 'REL-PLATFORM')?.message ?? '', /布局/);
});

test('[Z-399] 平台清单：读不懂（不是 JSON、过不了 protocol 的校验）也报，不让它混过去', async () => {
  const broken = await check(fixture({ [PLATFORM_FILE]: '{ 不是 json' }));
  assert.deepEqual(where(broken).filter((line) => line.startsWith('REL-PLATFORM')), [`REL-PLATFORM ${PLATFORM_FILE}`]);
  const invalid = await check(fixture({ [PLATFORM_FILE]: '{}\n' }));
  assert.deepEqual(where(invalid).filter((line) => line.startsWith('REL-PLATFORM')), [`REL-PLATFORM ${PLATFORM_FILE}`]);
});

// --- test-only.json (D One for each of the two doubles; K The control channel is in place and then added - -

test('[Z-419] test-only.json 里登记了 fake-model、scripted-model 两个替身插件，各有顶层的 markTestOnly 调用', async () => {
  const f = fixture();
  const report = await runCheck(makeReleaseCheck(options({ ...f, root: repoRoot })), repoRoot, { kind: 'all' });
  assert.equal(report.summary?.['testOnlyEntries'] !== undefined && Number(report.summary['testOnlyEntries']) >= 2, true);
  assert.deepEqual(report.findings.filter((item) => item.file.startsWith('packages/testkit/')), []);
  const listed = readJsonFile(repoRoot, 'tools/check/test-only.json').value['files'];
  assert.ok(Array.isArray(listed));
  assert.ok(listed.includes('packages/testkit/src/models/fake-model-plugin.ts'));
  assert.ok(listed.includes('packages/testkit/src/models/scripted-plugin.ts'));
});

test('[Z-430] 带测试专用标记的源文件一律登记在 test-only.json：packages 和 tools 下（不含测试、实验、样例）任何文件顶层调了 markTestOnly 的，清单里都要有', () => {
  const listed = readJsonFile(repoRoot, 'tools/check/test-only.json').value['files'];
  assert.ok(Array.isArray(listed));
  const marked = listFiles(repoRoot).filter((file) => (file.startsWith('packages/') || file.startsWith('tools/')) && file.endsWith('.ts') && !file.includes('/test/') && !file.includes('/dist/') && !file.includes('/node_modules/') && !file.includes('/fixtures/') && !file.startsWith('tools/experiments/'))
    .filter((file) => /^markTestOnly\('@@test-only@@\//m.test(fs.readFileSync(path.join(repoRoot, file), 'utf8')));
  assert.ok(marked.includes('packages/testkit/src/models/fault-proxy.ts'), '至少 FaultProxy 带标记，扫描才算有效');
  assert.ok(marked.includes('tools/control-channel.ts'), 'K 的控制通道带标记（Z-430 点名），扫描 tools 才算有效');
  assert.deepEqual(marked.filter((file) => !listed.includes(file)), [], '带标记却没登记');
  assert.deepEqual(listed.filter((file) => typeof file === 'string' && !marked.includes(file)), [], '登记了却没有顶层标记');
});

test('[Z-419] 这两个替身插件万一被打进安装包，标记会让第二道查法报出来', async () => {
  for (const [entry, name] of [['packages/testkit/src/models/fake-model-plugin.ts', 'fake-model'], ['packages/testkit/src/models/scripted-plugin.ts', 'scripted-model']] as const) {
    const built = await build({ absWorkingDir: repoRoot, entryPoints: [path.join(repoRoot, entry)], bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'silent' });
    const code = built.outputFiles[0]?.text ?? '';
    assert.ok(code.includes(`${PREFIX}${name}`), `${entry} 打出来的东西里没有 ${PREFIX}${name}`);
    const report = await check(fixture({ 'Contents/Resources/service/service.mjs': code }));
    assert.ok(where(report).includes('SR-82 Contents/Resources/service/service.mjs'), `${name} 没被查到`);
  }
});

// --- Platform list re-checked (11 section 3.3): in package platform.json Pass.protocol Check that three fields in the application package do not have absolute paths ---

const PLATFORM = 'Contents/Resources/platform.json';

test('[REL-PLATFORM] 系统自己的位置（shell.program、sandbox 清单）写绝对路径是对的，不报', async () => {
  const f = fixture();
  const text = PLATFORM_TEXT.replace('"program": "/bin/zsh"', `"program": ${JSON.stringify(path.join(f.root, 'zsh'))}`);
  assert.notEqual(text, PLATFORM_TEXT, '替换要真的发生');
  writeFiles(f.app, { [PLATFORM]: text });
  assert.deepEqual(where(await check(f)).filter((line) => line.startsWith('REL-PLATFORM')), []);
});

test('[REL-PLATFORM] 清单读不懂（不是 JSON、过不了 protocol 的校验）也报；文件不在不归这条（布局那条报）', async () => {
  const bad = fixture({ [PLATFORM]: '{ 不是 json' });
  assert.deepEqual(where(await check(bad)).filter((line) => line.startsWith('REL-PLATFORM')), [`REL-PLATFORM ${PLATFORM}`]);
  const invalid = fixture({ [PLATFORM]: '{"manifestVersion":1}\n' });
  assert.deepEqual(where(await check(invalid)).filter((line) => line.startsWith('REL-PLATFORM')), [`REL-PLATFORM ${PLATFORM}`]);
  const gone = fixture();
  fs.rmSync(path.join(gone.app, PLATFORM));
  const lines = where(await check(gone));
  assert.deepEqual(lines.filter((line) => line.startsWith('REL-PLATFORM')), []);
  assert.ok(lines.includes('REL-LAYOUT Contents/Resources/platform.json'));
});
