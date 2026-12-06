import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repoRoot } from '../../check/lib/files.js';
import { isRecord, readJsonFile, type JsonRecord } from '../../check/lib/json.js';
import { appNames, defaultDownloadDir, loadBundleConfig, validateBundleConfig } from '../../package/config.js';

function sample(): JsonRecord {
  return structuredClone(readJsonFile(repoRoot, 'packaging/macos/bundle.json').value);
}

// (a) Renumber the path to the parent node; value Yes undefined Just delete this one. Return the changed copy.
function edit(root: JsonRecord, at: readonly (string | number)[], value: unknown): JsonRecord {
  const copy = structuredClone(root);
  let node: unknown = copy;
  for (const key of at.slice(0, -1)) {
    node = Array.isArray(node) && typeof key === 'number' ? node[key] : isRecord(node) && typeof key === 'string' ? node[key] : undefined;
  }
  const last = at.at(-1);
  if (Array.isArray(node) && typeof last === 'number') node[last] = value;
  else if (isRecord(node) && typeof last === 'string' && value === undefined) delete node[last];
  else if (isRecord(node) && typeof last === 'string') node[last] = value;
  else throw new Error(`路径不对：${at.join('.')}`);
  return copy;
}

test('仓库里的 bundle.json 能过校验，取值与 11 第 9.6 节、D-17、X0-01 实测一致', () => {
  const loaded = loadBundleConfig(repoRoot);
  assert.ok(loaded.ok, JSON.stringify(loaded));
  const { config } = loaded;
  assert.deepEqual(config.fuses.local, { RunAsNode: false, EnableNodeOptionsEnvironmentVariable: false, EnableNodeCliInspectArguments: true });
  assert.deepEqual(config.fuses.release, { RunAsNode: false, EnableNodeOptionsEnvironmentVariable: false, EnableNodeCliInspectArguments: false });
  const jit = 'com.apple.security.cs.allow-jit';
  const noLibraryValidation = 'com.apple.security.cs.disable-library-validation';
  assert.deepEqual(config.entitlements.node, [jit]);
  assert.deepEqual(config.entitlements.app, [jit, noLibraryValidation]);
  assert.deepEqual(config.entitlements.electronHelpers, [jit, noLibraryValidation]);
  assert.deepEqual(config.entitlements.helper, []);
  assert.deepEqual(config.modes.local, { sign: 'adhoc', hardenedRuntime: true });
  assert.equal(config.electron.zipSha256, '4d7c429064087a47b855d9bd06c76ead4819b7f02b385de232d4a5c37ecef55f');
  assert.equal(config.layout.node, 'Contents/Resources/node/bin/node');
  assert.equal(config.layout.helper, 'Contents/Helpers/product-helper');
});

const BROKEN: readonly (readonly [string, readonly (string | number)[], unknown, RegExp])[] = [
  ['应用名缺了', ['app', 'name'], undefined, /app\.name/],
  ['标识不是反向域名', ['app', 'bundleId'], 'nodots', /app\.bundleId/],
  ['版本不是三段数字', ['app', 'version'], '1.0', /app\.version/],
  ['镜像地址不是 https', ['electron', 'mirror'], 'http://mirror.invalid/', /electron\.mirror/],
  ['镜像地址末尾没有斜杠', ['electron', 'mirror'], 'https://mirror.invalid/electron', /electron\.mirror/],
  ['压缩包摘要不是 64 位小写十六进制', ['electron', 'zipSha256'], 'ABC', /electron\.zipSha256/],
  ['系统程序的路径不是绝对路径', ['tools', 'curl'], 'curl', /tools\.curl/],
  ['git 的路径不是绝对路径', ['tools', 'git'], 'git', /tools\.git/],
  ['布局路径写成绝对路径', ['layout', 'node'], '/Contents/node', /layout\.node/],
  ['布局路径往上跳', ['layout', 'ui'], '../ui', /layout\.ui/],
  ['entitlements 不是 com.apple.security. 开头', ['entitlements', 'node'], ['allow-jit'], /entitlements\.node/],
  ['签名方式只认 adhoc', ['modes', 'local', 'sign'], 'none', /modes\.local\.sign/],
  ['熔断位少了 D-17 要显式写的一个', ['fuses', 'local', 'RunAsNode'], undefined, /fuses\.local\.RunAsNode/],
  ['熔断位名字不存在', ['fuses', 'local', 'NoSuchFuse'], true, /fuses\.local\.NoSuchFuse/],
  ['熔断位取值不是布尔', ['fuses', 'release', 'RunAsNode'], 'false', /fuses\.release\.RunAsNode/],
  ['esbuild 的格式只认 cjs、esm', ['bundles', 0, 'format'], 'amd', /bundles\[0\]\.format/],
  ['拷贝来源往上跳', ['copies', 0, 'from'], '../ui', /copies\[0\]\.from/],
  ['多出不认识的键', ['surprise'], 1, /surprise/],
  ['schema 不是 1', ['schema'], 2, /schema/],
];

for (const [name, at, value, expected] of BROKEN) {
  test(`校验：${name}`, () => {
    const result = validateBundleConfig(edit(sample(), at, value));
    assert.ok(!result.ok, '应该报问题');
    assert.ok(result.problems.some((problem) => expected.test(problem)), `问题里应指明位置：${result.problems.join('；')}`);
  });
}

test('校验：以 $ 开头的键是注释，哪一层都可以写', () => {
  const result = validateBundleConfig(edit(edit(sample(), ['app', '$note'], '随便写'), ['$top'], 1));
  assert.ok(result.ok, JSON.stringify(result));
});

test('校验：根不是对象就报问题，不抛错', () => {
  const result = validateBundleConfig([]);
  assert.ok(!result.ok && result.problems.length > 0);
});

test('appNames：没有变体就是配置里的名字和标识；变体加在后面，测试构建不和正式的共用系统授权记录', () => {
  const loaded = loadBundleConfig(repoRoot);
  assert.ok(loaded.ok);
  assert.deepEqual(appNames(loaded.config), { ok: true, names: { name: 'Product', bundleId: 'com.example.product', dotApp: 'Product.app', suffix: '', variant: null } });
  assert.deepEqual(appNames(loaded.config, 'h-test'), { ok: true, names: { name: 'Product-h-test', bundleId: 'com.example.product.h-test', dotApp: 'Product-h-test.app', suffix: '-h-test', variant: 'h-test' } });
  for (const bad of ['', 'H', '-x', 'a_b', 'a b', 'x'.repeat(17)]) assert.equal(appNames(loaded.config, bad).ok, false, bad);
});

test('defaultDownloadDir：主目录下的工具链下载目录；没有 HOME 就说明', () => {
  assert.deepEqual(defaultDownloadDir({ HOME: '/h' }), { ok: true, dir: '/h/.local/share/team-agent/toolchain/_download' });
  assert.equal(defaultDownloadDir({}).ok, false);
  assert.equal(defaultDownloadDir({ HOME: '' }).ok, false);
});
