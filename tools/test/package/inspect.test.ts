import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../../check/lib/files.js';
import { appNames, loadBundleConfig, type BundleConfig } from '../../package/config.js';
import type { RunResult } from '../../package/exec.js';
import { inspectApp, parseCodesignDetails, parseEntitlementKeys, signatureProblems, type Runner } from '../../package/inspect.js';
import { makeTempDir, writeFiles } from '../support.js';

function realConfig(): BundleConfig {
  const loaded = loadBundleConfig(repoRoot);
  assert.ok(loaded.ok, JSON.stringify(loaded));
  return loaded.config;
}

const DETAILS = `Executable=/x/Product
Identifier=com.example.product.h-test
Format=app bundle with Mach-O thin (arm64)
CodeDirectory v=20500 size=1234 flags=0x10002(adhoc,runtime) hashes=30+7 location=embedded
Signature=adhoc
TeamIdentifier=not set
`;

test('parseCodesignDetails 读出签名方式、标志、标识', () => {
  assert.deepEqual(parseCodesignDetails(DETAILS), { signature: 'adhoc', flags: '0x10002(adhoc,runtime)', identifier: 'com.example.product.h-test' });
  assert.deepEqual(parseCodesignDetails('不是 codesign 的输出'), { signature: null, flags: null, identifier: null });
});

test('parseEntitlementKeys 读出 plist 里的键，没有 entitlements 时是空的', () => {
  const xml = '<?xml version="1.0"?><plist version="1.0"><dict><key>com.apple.security.cs.allow-jit</key><true/><key>com.apple.security.cs.disable-library-validation</key><true/></dict></plist>';
  assert.deepEqual(parseEntitlementKeys(xml), ['com.apple.security.cs.allow-jit', 'com.apple.security.cs.disable-library-validation']);
  assert.deepEqual(parseEntitlementKeys(''), []);
});

const GOOD = { signature: 'adhoc', flags: '0x10002(adhoc,runtime)', identifier: 'id.x', entitlements: ['com.apple.security.cs.allow-jit'] };

test('signatureProblems：相符就没有问题；签名方式、Hardened Runtime、标识、entitlements 各自报问题', () => {
  const want = { identifier: 'id.x', entitlements: ['com.apple.security.cs.allow-jit'], hardened: true };
  assert.deepEqual(signatureProblems('Node', GOOD, want), []);
  assert.match(signatureProblems('Node', { ...GOOD, signature: null }, want).join(), /Node.*签名/);
  assert.match(signatureProblems('Node', { ...GOOD, flags: '0x2(adhoc)' }, want).join(), /Node.*Hardened Runtime/);
  assert.match(signatureProblems('Node', { ...GOOD, identifier: 'node-5555' }, want).join(), /Node.*标识.*id\.x/);
  assert.match(signatureProblems('Node', { ...GOOD, entitlements: [] }, want).join(), /Node.*entitlements/);
  assert.match(signatureProblems('Node', { ...GOOD, entitlements: ['com.apple.security.cs.allow-jit', 'com.apple.security.device.camera'] }, want).join(), /camera/);
  assert.deepEqual(signatureProblems('Node', { ...GOOD, flags: '0x2(adhoc)' }, { ...want, hardened: false }), []);
});

const SYNTH_FUSES = Buffer.concat([
  Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX'),
  // RunAsNode Off, CookieEncryption Off, NodeOptions Off, CliInspect Open, the rest of the picture.Electron Default
  Buffer.from([1, 9, 0x30, 0x30, 0x30, 0x31, 0x30, 0x30, 0x30, 0x31, 0x31]),
]);

function app(options: { helper?: boolean } = { helper: true }): string {
  const root = makeTempDir('inspect-app');
  const dir = path.join(root, 'Product-h-test.app');
  writeFiles(dir, {
    'Contents/Info.plist': 'plist',
    'Contents/Frameworks/Electron Framework.framework/Electron Framework': SYNTH_FUSES,
    'Contents/Resources/node/bin/node': 'node',
    'Contents/Frameworks/Product-h-test Helper (Renderer).app/x': 'h',
  });
  if (options.helper === true) writeFiles(dir, { 'Contents/Helpers/product-helper': 'helper' });
  return dir;
}

interface Canned { verifyCode?: number; plist?: Record<string, unknown>; signatures?: Record<string, { details: string; entitlements: string[] }> }

const PLIST = {
  CFBundleIdentifier: 'com.example.product.h-test',
  CFBundleName: 'Product-h-test',
  CFBundleExecutable: 'Product-h-test',
  LSMinimumSystemVersion: '14.0',
  NSLocalNetworkUsageDescription: '本应用在本机运行服务，并让同一局域网里的手机打开它的页面。',
};

function details(identifier: string): string {
  return DETAILS.replace('com.example.product.h-test', identifier);
}

function entitlementXml(keys: string[]): string {
  return `<?xml version="1.0"?><plist version="1.0"><dict>${keys.map((key) => `<key>${key}</key><true/>`).join('')}</dict></plist>`;
}

const JIT = 'com.apple.security.cs.allow-jit';
const NOLIB = 'com.apple.security.cs.disable-library-validation';

function runner(appPath: string, canned: Canned = {}): Runner {
  const signatures = canned.signatures ?? {
    [appPath]: { details: details('com.example.product.h-test'), entitlements: [JIT, NOLIB] },
    [path.join(appPath, 'Contents/Frameworks/Electron Framework.framework')]: { details: details('com.github.Electron.framework'), entitlements: [] },
    [path.join(appPath, 'Contents/Frameworks/Product-h-test Helper (Renderer).app')]: { details: details('com.example.product.h-test.helper'), entitlements: [JIT, NOLIB] },
    [path.join(appPath, 'Contents/Resources/node/bin/node')]: { details: details('com.example.product.h-test.node'), entitlements: [JIT] },
    [path.join(appPath, 'Contents/Helpers/product-helper')]: { details: details('com.example.product.h-test.product-helper'), entitlements: [] },
  };
  return async (command, args): Promise<RunResult> => {
    const target = args[args.length - 1] ?? '';
    const base = path.basename(command);
    if (base === 'codesign' && args[0] === '--verify') return { code: canned.verifyCode ?? 0, stdout: '', stderr: 'valid on disk' };
    if (base === 'codesign' && args[0] === '-dv') return { code: 0, stdout: '', stderr: signatures[target]?.details ?? '' };
    if (base === 'codesign' && args[0] === '-d') return { code: 0, stdout: entitlementXml(signatures[target]?.entitlements ?? []), stderr: '' };
    if (base === 'plutil') return { code: 0, stdout: JSON.stringify(canned.plist ?? PLIST), stderr: '' };
    return { code: 127, stdout: '', stderr: `没准备这个命令：${command}` };
  };
}

function names(): ReturnType<typeof appNames> {
  return appNames(realConfig(), 'h-test');
}

test('inspectApp：各处都相符就没有问题（辅助程序已进包，签名也核对）', async () => {
  const appPath = app();
  const n = names();
  assert.ok(n.ok);
  const result = await inspectApp({ app: appPath, config: realConfig(), names: n.names, mode: 'local', macosMinimum: '14.0', run: runner(appPath) });
  assert.deepEqual(result.problems, []);
  assert.notEqual(result.facts.signatures['helper'], 'absent');
  assert.equal(result.facts.fuses['RunAsNode'], 'disabled');
  assert.ok(result.facts.bytes > 0);
});

test('inspectApp：辅助程序不在是问题（不再豁免，F2 的 installHelper 已接上）', async () => {
  const appPath = app({ helper: false });
  const n = names();
  assert.ok(n.ok);
  const result = await inspectApp({ app: appPath, config: realConfig(), names: n.names, mode: 'local', macosMinimum: '14.0', run: runner(appPath) });
  assert.ok(result.problems.some((line) => /辅助程序 不在/.test(line)), result.problems.join('\n'));
  assert.equal(result.facts.signatures['helper'], 'absent');
});

test('inspectApp：辅助程序在时也核对它的标识与 entitlements', async () => {
  const appPath = app({ helper: true });
  const n = names();
  assert.ok(n.ok);
  const wrong = runner(appPath, { signatures: { [path.join(appPath, 'Contents/Helpers/product-helper')]: { details: details('product-helper-5555'), entitlements: [] } } });
  const result = await inspectApp({ app: appPath, config: realConfig(), names: n.names, mode: 'local', macosMinimum: '14.0', run: wrong });
  assert.ok(result.problems.some((line) => /辅助程序.*标识/.test(line)), result.problems.join('\n'));
});

test('inspectApp：codesign --verify 不过、Info.plist 的键不对、熔断位不对，都报出来', async () => {
  const appPath = app();
  const n = names();
  assert.ok(n.ok);
  const plist = { ...PLIST, CFBundleIdentifier: 'com.other', LSMinimumSystemVersion: '10.0', NSLocalNetworkUsageDescription: undefined };
  const result = await inspectApp({ app: appPath, config: realConfig(), names: n.names, mode: 'local', macosMinimum: '14.0', run: runner(appPath, { verifyCode: 1, plist }) });
  const text = result.problems.join('\n');
  assert.match(text, /codesign --verify/);
  assert.match(text, /CFBundleIdentifier/);
  assert.match(text, /LSMinimumSystemVersion/);
  assert.match(text, /NSLocalNetworkUsageDescription/);
  fs.writeFileSync(path.join(appPath, 'Contents/Frameworks/Electron Framework.framework/Electron Framework'), Buffer.concat([Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX'), Buffer.from([1, 9, 0x31, 0x30, 0x30, 0x30, 0x30, 0x30, 0x30, 0x31, 0x31])]));
  const flipped = await inspectApp({ app: appPath, config: realConfig(), names: n.names, mode: 'local', macosMinimum: '14.0', run: runner(appPath) });
  assert.match(flipped.problems.join('\n'), /RunAsNode/);
  assert.match(flipped.problems.join('\n'), /EnableNodeCliInspectArguments/);
});
