import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../../check/lib/files.js';
import { entitlementsPlist, isMachO, roleOf } from '../../package/entitlements.js';
import { appNames, loadBundleConfig, type BundleConfig } from '../../package/config.js';
import { isCodeToSign, osxSignOptions } from '../../package/sign.js';
import { makeTempDir } from '../support.js';

function config(): BundleConfig {
  const loaded = loadBundleConfig(repoRoot);
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.problems.join('\n'));
  return loaded.config;
}

const NAMES = ((): ReturnType<typeof appNames> => appNames(config(), 'h-test'))();

test('entitlements 的 plist 文本整段比对', () => {
  assert.equal(
    entitlementsPlist(['com.apple.security.cs.allow-jit', 'com.apple.security.cs.disable-library-validation']),
    '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n  <key>com.apple.security.cs.allow-jit</key>\n  <true/>\n  <key>com.apple.security.cs.disable-library-validation</key>\n  <true/>\n</dict>\n</plist>\n',
  );
});

test('没有任何权限时 plist 里是空的 dict', () => {
  assert.equal(
    entitlementsPlist([]),
    '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n</dict>\n</plist>\n',
  );
});

test('roleOf：附带的 Node、辅助程序、Electron 的 Helper、其余都是主程序', () => {
  const { layout } = config();
  const app = '/x/Product.app';
  assert.equal(roleOf(`${app}/${layout.node}`, layout), 'node');
  assert.equal(roleOf(`${app}/${layout.helper}`, layout), 'helper');
  assert.equal(roleOf(`${app}/Contents/Frameworks/Product Helper (Renderer).app`, layout), 'electronHelpers');
  assert.equal(roleOf(`${app}/Contents/Frameworks/Product Helper.app/Contents/MacOS/Product Helper`, layout), 'electronHelpers');
  assert.equal(roleOf(`${app}/Contents/MacOS/Product`, layout), 'app');
  assert.equal(roleOf(`${app}/Contents/Frameworks/Electron Framework.framework`, layout), 'app');
  // It's a name.Helper But not here.Frameworks- No, it doesn't count.Electron It's...Helper
  assert.equal(roleOf(`${app}/Contents/Resources/Helper.app`, layout), 'app');
});

function binary(dir: string, name: string, bytes: number[]): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, Buffer.from(bytes));
  return file;
}

test('isMachO 认四种魔数，不认文本和不足 4 字节的文件', () => {
  const dir = makeTempDir('macho');
  assert.equal(isMachO(binary(dir, 'a', [0xfe, 0xed, 0xfa, 0xcf, 1, 2])), true);
  assert.equal(isMachO(binary(dir, 'b', [0xcf, 0xfa, 0xed, 0xfe, 1, 2])), true);
  assert.equal(isMachO(binary(dir, 'c', [0xca, 0xfe, 0xba, 0xbe, 1])), true);
  assert.equal(isMachO(binary(dir, 'd', [0xbe, 0xba, 0xfe, 0xca, 1])), true);
  assert.equal(isMachO(binary(dir, 'e', [0x23, 0x21, 0x2f, 0x62])), false);
  assert.equal(isMachO(binary(dir, 'f', [0xfe, 0xed, 0xfa])), false);
  assert.equal(isMachO(binary(dir, 'g', [])), false);
});

test('isCodeToSign：目录和 Mach-O 要签，数据文件不签', () => {
  const dir = makeTempDir('tosign');
  assert.equal(isCodeToSign(dir), true);
  assert.equal(isCodeToSign(binary(dir, 'exe', [0xcf, 0xfa, 0xed, 0xfe, 0, 0])), true);
  assert.equal(isCodeToSign(binary(dir, 'icudtl.dat', [1, 2, 3, 4, 5, 6])), false);
});

function options(count?: Record<string, number>): ReturnType<typeof osxSignOptions> {
  assert.ok(NAMES.ok);
  return osxSignOptions({
    config: config(),
    names: NAMES.names,
    entitlementFiles: { app: '/e/app.plist', electronHelpers: '/e/eh.plist', node: '/e/node.plist', helper: '/e/helper.plist' },
    ...(count === undefined ? {} : { onSign: (role: string) => void (count[role] = (count[role] ?? 0) + 1) }),
  });
}

test('osxSign 参数：临时签名、不验钥匙串、不加时间戳、出错就停', () => {
  const opts = options();
  assert.equal(opts.identity, '-');
  assert.equal(opts.identityValidation, false);
  assert.equal(opts.preAutoEntitlements, false);
  assert.equal(opts.continueOnError, false);
});

test('osxSign 的 ignore：数据文件被忽略，Mach-O 与目录不被忽略', () => {
  const dir = makeTempDir('ignore');
  const { ignore } = options();
  assert.equal(ignore(binary(dir, 'resources.pak', [1, 2, 3, 4, 5])), true);
  assert.equal(ignore(binary(dir, 'exe', [0xcf, 0xfa, 0xed, 0xfe, 0])), false);
  assert.equal(ignore(dir), false);
});

test('optionsForFile：各角色拿各自的 entitlements，外层程序有固定标识，其余不加标识', () => {
  const count: Record<string, number> = {};
  const opts = options(count);
  const { optionsForFile } = opts;
  const layout = config().layout;
  const app = '/x/Product-h-test.app';
  const forFile = (file: string): ReturnType<typeof optionsForFile> => optionsForFile(file);
  const node = forFile(`${app}/${layout.node}`);
  assert.equal(node.entitlements, '/e/node.plist');
  assert.deepEqual(node.additionalArguments, ['--identifier', 'com.example.product.h-test.node']);
  assert.equal(node.hardenedRuntime, true);
  assert.equal(node.timestamp, 'none');
  const helper = forFile(`${app}/${layout.helper}`);
  assert.equal(helper.entitlements, '/e/helper.plist');
  assert.deepEqual(helper.additionalArguments, ['--identifier', 'com.example.product.h-test.product-helper']);
  const eh = forFile(`${app}/Contents/Frameworks/Product-h-test Helper (GPU).app`);
  assert.equal(eh.entitlements, '/e/eh.plist');
  assert.equal(eh.additionalArguments, undefined);
  const main = forFile(`${app}/Contents/MacOS/Product-h-test`);
  assert.equal(main.entitlements, '/e/app.plist');
  assert.equal(main.additionalArguments, undefined);
  assert.deepEqual(count, { node: 1, helper: 1, electronHelpers: 1, app: 1 });
});

test('hardenedRuntime 取配置里 modes.local 的值', () => {
  const cfg = config();
  assert.ok(NAMES.ok);
  const off: BundleConfig = { ...cfg, modes: { local: { sign: 'adhoc', hardenedRuntime: false } } };
  const opts = osxSignOptions({ config: off, names: NAMES.names, entitlementFiles: { app: 'a', electronHelpers: 'b', node: 'c', helper: 'd' } });
  const result = opts.optionsForFile('/x/Product.app/Contents/MacOS/Product');
  assert.equal(result.hardenedRuntime, false);
});
