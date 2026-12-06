import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPlainObject, parseJson, platformManifest, type PlatformManifest, type SchemaIssue } from '../src/index.js';
import { anyValue, rng } from './support/random.js';

function issues(result: { ok: boolean; issues?: readonly SchemaIssue[] }): readonly SchemaIssue[] {
  return result.ok ? [] : result.issues ?? [];
}

// The values are neutral: check:platform, check:tests Yeah.packages/The source code below and the amount of text associated with the test stop system, macOS The real value is packaging/Lee P1-19 (the remainder)
const sample: PlatformManifest = {
  manifestVersion: 1,
  os: { family: 'demo', displayName: 'Demo OS' },
  runtime: { node: 'runtime/node/bin/node', service: 'runtime/service/service.mjs' },
  helper: {
    executable: 'helpers/product-helper', route: 'A', standaloneRoute: 'A', launchCommand: ['launch-demo', '-b', 'com.example.product.helper'],
    permissionsHolder: '本产品', selfAppIds: ['com.example.product', 'com.example.product.helper'],
  },
  shell: {
    program: '/bin/sh', args: ['-c'], envProbeArgs: ['-i', '-l', '-c', 'dump-env -0'], snapshotArgs: ['-i', '-l', '-c', 'dump-settings'],
    snapshotLoad: '[ -r "$PRODUCT_SHELL_SNAPSHOT" ] && . "$PRODUCT_SHELL_SNAPSHOT"', kind: 'posix', displayName: 'sh',
  },
  env: {
    drop: ['NODE_OPTIONS', 'NODE_CHANNEL_FD'],
    set: { TMPDIR: '${scratch}/tmp', NO_COLOR: '1', TERM: 'dumb' },
    cacheVars: { npm_config_cache: '${scratch}/cache/npm', XDG_CACHE_HOME: '${scratch}/cache/xdg' },
  },
  policy: {
    commandRules: [{ program: 'demo-wipe', args: ['erase*'], category: 'catastrophic', keyArity: 2 }],
    credentialPaths: ['${home}/.demo-keys'], systemConfigPaths: ['${home}/.demo-login-items'],
    appCatalog: [{ appId: 'com.example.terminal', strictness: 'never', why: '能运行命令' }], safeShortcuts: ['Primary+C'],
  },
  sandbox: {
    sensitiveReadDeny: ['${dataDir}'], tempWritable: ['${tmp}', '${home}/.demo-tmp'], runtimeReadRoots: ['${appRoot}/runtime'], systemWriteProtected: ['${appRoot}'],
    denialPatterns: ['operation not permitted'], detection: ['os_error', 'os_log', 'inferred'], loopback: 'proxy_only',
  },
  browser: { channel: 'chrome', executablePath: 'browsers/chrome', installHelpUrl: 'https://example.com/chrome', cftAllowed: false },
  desktop: {
    available: true, permissions: ['accessibility', 'screen_recording'],
    settingsUrls: { accessibility: 'demo-settings:accessibility', screen_recording: 'demo-settings:screen' },
    shortcutModifier: 'Meta', agentHints: ['这台电脑的快捷键用 Command（Meta）。'],
  },
  lan: { bonjourNameCommand: ['name-demo', '--get', 'LocalHostName'] },
};

// Write only the required entries: two optional fields are not written, and arrays and maps are empty (in case of a single field)06b Your own.macOS Example policy Five are empty arrays.
const minimal: PlatformManifest = {
  manifestVersion: 1,
  os: { family: 'demo', displayName: 'Demo OS' },
  runtime: { node: 'node', service: 'service.mjs' },
  helper: { executable: 'product-helper', route: 'B', standaloneRoute: 'B', permissionsHolder: '辅助程序', selfAppIds: [] },
  shell: { program: '/bin/sh', args: [], envProbeArgs: [], snapshotArgs: [], snapshotLoad: '', kind: 'posix', displayName: 'sh' },
  env: { drop: [], set: {}, cacheVars: {} },
  policy: { commandRules: [], credentialPaths: [], systemConfigPaths: [], appCatalog: [], safeShortcuts: [] },
  sandbox: { sensitiveReadDeny: [], tempWritable: [], runtimeReadRoots: [], systemWriteProtected: [], denialPatterns: [], detection: [], loopback: 'deny_product' },
  browser: { channel: 'chrome', installHelpUrl: 'https://example.com/chrome', cftAllowed: true },
  desktop: { available: false, permissions: [], settingsUrls: {}, shortcutModifier: 'Control', agentHints: [] },
};

// 06b Section 9 helper.launchCommand, browser.executablePath All fields outside, copying from interface to interface, not from detected code.
const REQUIRED = [
  'manifestVersion', 'os', 'runtime', 'helper', 'shell', 'env', 'policy', 'sandbox', 'browser', 'desktop',
  'os.family', 'os.displayName', 'runtime.node', 'runtime.service',
  'helper.executable', 'helper.route', 'helper.standaloneRoute', 'helper.permissionsHolder', 'helper.selfAppIds',
  'shell.program', 'shell.args', 'shell.envProbeArgs', 'shell.snapshotArgs', 'shell.snapshotLoad', 'shell.kind', 'shell.displayName',
  'env.drop', 'env.set', 'env.cacheVars',
  'policy.commandRules', 'policy.credentialPaths', 'policy.systemConfigPaths', 'policy.appCatalog', 'policy.safeShortcuts',
  'sandbox.sensitiveReadDeny', 'sandbox.tempWritable', 'sandbox.runtimeReadRoots', 'sandbox.systemWriteProtected', 'sandbox.denialPatterns', 'sandbox.detection', 'sandbox.loopback',
  'browser.channel', 'browser.installHelpUrl', 'browser.cftAllowed',
  'desktop.available', 'desktop.permissions', 'desktop.settingsUrls', 'desktop.shortcutModifier', 'desktop.agentHints',
];
const LEVELS = ['', 'os', 'runtime', 'helper', 'shell', 'env', 'policy', 'sandbox', 'browser', 'desktop', 'lan'];

// Copy the sample and make a little change in the object that the path points to.
function edited(holderPath: string, change: (holder: Record<string, unknown>) => void): unknown {
  const root: unknown = structuredClone(sample);
  let holder: unknown = root;
  for (const key of holderPath === '' ? [] : holderPath.split('.')) holder = isPlainObject(holder) ? holder[key] : undefined;
  if (!isPlainObject(holder)) throw new Error(`测试里的路径写错了：${holderPath}`);
  change(holder);
  return root;
}

function parentOf(path: string): string {
  return path.includes('.') ? path.slice(0, path.lastIndexOf('.')) : '';
}

function without(path: string): unknown {
  return edited(parentOf(path), (holder) => { delete holder[path.slice(path.lastIndexOf('.') + 1)]; });
}

function withValue(path: string, value: unknown): unknown {
  return edited(parentOf(path), (holder) => { holder[path.slice(path.lastIndexOf('.') + 1)] = value; });
}

function check(path: string, value: unknown): readonly SchemaIssue[] {
  return issues(platformManifest.check(withValue(path, value)));
}

test('[CR-03] PlatformManifest：06b 第 9 节的字段全写的、只写必填的都合格，原样返回', () => {
  assert.deepEqual(platformManifest.check(sample), { ok: true, value: sample });
  assert.deepEqual(platformManifest.check(minimal), { ok: true, value: minimal });
  assert.equal(platformManifest.name, 'PlatformManifest');
  for (const optional of ['helper.launchCommand', 'browser.executablePath', 'lan']) assert.equal(platformManifest.check(without(optional)).ok, true, optional);
});

test('[CR-03] PlatformManifest：49 个必填字段缺哪个报哪个，路径写到那个字段', () => {
  assert.equal(REQUIRED.length, 49);
  for (const path of REQUIRED) {
    assert.deepEqual(issues(platformManifest.check(without(path))), [{ path, message: '缺少必填字段' }], path);
  }
});

test('[CR-03] PlatformManifest：每一层多出的键都报“不认识的字段”（06b：不认识的键，本机服务拒绝启动）', () => {
  for (const level of LEVELS) {
    const path = level === '' ? 'extra' : `${level}.extra`;
    const broken = edited(level, (holder) => { holder['extra'] = 1; });
    assert.deepEqual(issues(platformManifest.check(broken)), [{ path, message: '不认识的字段' }], level);
  }
});

test('[CR-03] 取值只能是 06b 第 9 节列的几个：route 可以是 A2，standaloneRoute 不行', () => {
  for (const value of ['A', 'A2', 'B']) assert.deepEqual(check('helper.route', value), [], value);
  for (const value of ['A', 'B']) assert.deepEqual(check('helper.standaloneRoute', value), [], value);
  assert.deepEqual(check('helper.route', 'C'), [{ path: 'helper.route', message: '应为 "A"、"A2"、"B" 之一，实际是字符串' }]);
  assert.deepEqual(check('helper.standaloneRoute', 'A2'), [{ path: 'helper.standaloneRoute', message: '应为 "A"、"B" 之一，实际是字符串' }]);
  assert.deepEqual(check('manifestVersion', 2), [{ path: 'manifestVersion', message: '应为 1，实际是数' }]);
  assert.deepEqual(check('browser.channel', 'firefox'), [{ path: 'browser.channel', message: '应为 "chrome"，实际是字符串' }]);
  assert.deepEqual(check('desktop.shortcutModifier', 'Alt'), [{ path: 'desktop.shortcutModifier', message: '应为 "Meta"、"Control" 之一，实际是字符串' }]);
  for (const value of ['Meta', 'Control']) assert.deepEqual(check('desktop.shortcutModifier', value), [], value);
  // shell.kind Only two for now.06b There's a third value.Windows The one.shell) Write packages/The source code will be check:platform Stop, see the "three provisional" rule 1.
  for (const value of ['posix', 'cmd']) assert.deepEqual(check('shell.kind', value), [], value);
  assert.deepEqual(check('shell.kind', 'fish'), [{ path: 'shell.kind', message: '应为 "posix"、"cmd" 之一，实际是字符串' }]);
  assert.deepEqual(check('browser.cftAllowed', 'no'), [{ path: 'browser.cftAllowed', message: '应为布尔值，实际是字符串' }]);
});

test('[CR-03] 权限种类：desktop.permissions 的项和 settingsUrls 的键只能是 06b 第 3 节的四种', () => {
  assert.deepEqual(check('desktop.permissions', ['accessibility', 'screen_recording', 'post_events', 'input_monitoring']), []);
  assert.deepEqual(check('desktop.permissions', ['camera']), [
    { path: 'desktop.permissions[0]', message: '应为 "accessibility"、"screen_recording"、"post_events"、"input_monitoring" 之一，实际是字符串' },
  ]);
  assert.deepEqual(check('desktop.settingsUrls', { post_events: 'demo-settings:events' }), []);
  assert.deepEqual(check('desktop.settingsUrls', { camera: 'demo-settings:camera' }).map((issue) => issue.path), ['desktop.settingsUrls.camera']);
  assert.deepEqual(check('desktop.settingsUrls', { accessibility: '' }), [{ path: 'desktop.settingsUrls.accessibility', message: '长度应不少于 1' }]);
});

test('[CR-03] 名字、路径、命令、标识不许是空字符串；env.set 的取值可以为空，数组可以为空', () => {
  const scalars = [
    'os.family', 'os.displayName', 'runtime.node', 'runtime.service', 'helper.executable', 'helper.permissionsHolder',
    'shell.program', 'shell.displayName', 'browser.executablePath', 'browser.installHelpUrl',
  ];
  for (const path of scalars) assert.deepEqual(check(path, ''), [{ path, message: '长度应不少于 1' }], path);
  const lists = [
    'helper.launchCommand', 'lan.bonjourNameCommand', 'helper.selfAppIds', 'env.drop', 'sandbox.sensitiveReadDeny', 'sandbox.tempWritable',
    'sandbox.runtimeReadRoots', 'sandbox.systemWriteProtected', 'sandbox.denialPatterns', 'desktop.agentHints',
  ];
  for (const path of lists) assert.deepEqual(check(path, ['']), [{ path: `${path}[0]`, message: '长度应不少于 1' }], path);
  assert.deepEqual(check('helper.launchCommand', []), [{ path: 'helper.launchCommand', message: '长度应不少于 1' }]);
  assert.deepEqual(check('lan.bonjourNameCommand', []), [{ path: 'lan.bonjourNameCommand', message: '长度应不少于 1' }]);
  assert.deepEqual(check('env.cacheVars', { CACHE: '' }), [{ path: 'env.cacheVars.CACHE', message: '长度应不少于 1' }]);
  assert.deepEqual(check('env.set', { '': 'x' }).map((issue) => issue.message), ['长度应不少于 1']);
  assert.deepEqual(check('env.set', { QUIET: '' }), []);
  for (const path of lists.filter((entry) => entry !== 'helper.launchCommand' && entry !== 'lan.bonjourNameCommand')) assert.deepEqual(check(path, []), [], path);
});

test('[CR-03] 可以为空的只有 shell 三个参数列表里的单项和 snapshotLoad；snapshotLoad 与 snapshotArgs 要么都空要么都有', () => {
  for (const path of ['shell.args', 'shell.envProbeArgs', 'shell.snapshotArgs']) assert.deepEqual(check(path, ['', '-c', '']), [], path);
  assert.deepEqual(check('shell.snapshotLoad', '').map((issue) => issue.path), ['shell']);
  assert.deepEqual(check('shell.snapshotArgs', []).map((issue) => issue.path), ['shell']);
  assert.match(check('shell.snapshotArgs', [])[0]?.message ?? '', /snapshotLoad/);
  const none = edited('shell', (holder) => { holder['snapshotLoad'] = ''; holder['snapshotArgs'] = []; });
  assert.deepEqual(issues(platformManifest.check(none)), []);
  assert.deepEqual(check('shell.envProbeArgs', []), []);
  assert.deepEqual(check('shell.snapshotLoad', 3), [{ path: 'shell.snapshotLoad', message: '应为字符串，实际是数' }]);
});

test('[CR-03] 路径类字段里的变量只能是五个：八处都查，别的字段不查', () => {
  const bad = '${hmoe}/x';
  const good = ['${home}/a', '${tmp}', '${dataDir}', '${appRoot}', '${scratch}/b'];
  assert.deepEqual(check('env.set', { TMPDIR: bad }).map((issue) => issue.path), ['env.set.TMPDIR']);
  assert.deepEqual(check('env.cacheVars', { CACHE: bad }).map((issue) => issue.path), ['env.cacheVars.CACHE']);
  assert.deepEqual(check('env.set', Object.fromEntries(good.map((entry, i) => [`V${i}`, entry]))), []);
  const startup = ['sandbox.sensitiveReadDeny', 'sandbox.tempWritable', 'sandbox.systemWriteProtected'];
  for (const path of ['sandbox.runtimeReadRoots', 'policy.credentialPaths', 'policy.systemConfigPaths']) {
    assert.deepEqual(check(path, [bad]).map((issue) => issue.path), [`${path}[0]`], path);
    assert.deepEqual(check(path, good), [], path);
  }
  // Three lists that are on-start (all)Agent Common) $ {scratch♪ No value: 06b Section 9 scratch Only one that's starting Agent"and only when the order is given."
  for (const path of startup) {
    assert.deepEqual(check(path, [bad]).map((issue) => issue.path), [`${path}[0]`], path);
    assert.deepEqual(check(path, good.slice(0, 4)), [], path);
    assert.deepEqual(check(path, ['${scratch}/b']).map((issue) => issue.path), [`${path}[0]`], path);
    assert.match(check(path, ['${home}/ok', '${scratch}'])[0]?.message ?? '', /\$\{scratch\}.*启动/, path);
    assert.deepEqual(check(path, ['${home}/ok', '${scratch}']).map((issue) => issue.path), [`${path}[1]`], path);
  }
  assert.match(check('sandbox.sensitiveReadDeny', ['${home'])[0]?.message ?? '', /\$\{home\}、\$\{tmp\}、\$\{dataDir\}、\$\{appRoot\}、\$\{scratch\}/);
  assert.deepEqual(check('desktop.agentHints', ['提示里写 ${这样} 不是路径']), []);
  assert.deepEqual(check('shell.args', ['-c', '${不查}']), []);
});

// The value of the sandbox column (in the 06b Section 9 loopback Default proxy_only Switches.exec.allowLocalBinding Use when opening deny_product- Old.all Get rid of it.
test('[CR-03] sandbox.loopback 只有 proxy_only、deny_product 两个（all 已去掉）；detection 三档；denialPatterns 的项不许为空', () => {
  for (const loopback of ['proxy_only', 'deny_product']) assert.deepEqual(check('sandbox.loopback', loopback), [], loopback);
  assert.deepEqual(check('sandbox.loopback', 'all'), [{ path: 'sandbox.loopback', message: '应为 "proxy_only"、"deny_product" 之一，实际是字符串' }]);
  assert.deepEqual(check('sandbox.loopback', 'proxy'), [{ path: 'sandbox.loopback', message: '应为 "proxy_only"、"deny_product" 之一，实际是字符串' }]);
  assert.deepEqual(check('sandbox.detection', ['os_error', 'os_log', 'inferred']), []);
  assert.deepEqual(check('sandbox.detection', ['os_trace']), [
    { path: 'sandbox.detection[0]', message: '应为 "os_error"、"os_log"、"inferred" 之一，实际是字符串' },
  ]);
  assert.deepEqual(check('sandbox.denialPatterns', ['']), [{ path: 'sandbox.denialPatterns[0]', message: '长度应不少于 1' }]);
});

// 06b Section 9 lan An optional column (LAN)Host Alternative name for white list,08 D-16); write at least one, each one, and the path variable is not spread, so don't look.
test('[CR-03] lan：可以不写；写了 bonjourNameCommand 至少一项非空；不展开路径变量；不认识的键报错', () => {
  assert.equal(platformManifest.check(without('lan')).ok, true);
  assert.deepEqual(check('lan', {}), [{ path: 'lan.bonjourNameCommand', message: '缺少必填字段' }]);
  assert.deepEqual(check('lan', { bonjourNameCommand: ['x'], extra: 1 }), [{ path: 'lan.extra', message: '不认识的字段' }]);
  assert.deepEqual(check('lan.bonjourNameCommand', ['name-demo', '${hmoe}/x']), []);
});

test('[CR-03] 旧字段 env.pluginPass 删了：写了就是“不认识的字段”（插件不进沙箱，环境整份继承）', () => {
  assert.deepEqual(issues(platformManifest.check(edited('env', (holder) => { holder['pluginPass'] = []; }))), [{ path: 'env.pluginPass', message: '不认识的字段' }]);
});

test('[CR-03] 旧字段不再认：shell.probeArgs、env.pass 现在是“不认识的字段”（Z-217、Z-230）', () => {
  assert.deepEqual(issues(platformManifest.check(edited('shell', (holder) => { holder['probeArgs'] = []; }))), [{ path: 'shell.probeArgs', message: '不认识的字段' }]);
  assert.deepEqual(issues(platformManifest.check(edited('env', (holder) => { holder['pass'] = ['PATH']; }))), [{ path: 'env.pass', message: '不认识的字段' }]);
});

test('[CR-03] PlatformManifest：JSON 文本经 parseJson 往返相等；缺字段的文本按字段顺序报', () => {
  assert.deepEqual(parseJson(JSON.stringify(sample), platformManifest), { ok: true, value: sample });
  assert.deepEqual(parseJson(JSON.stringify(minimal), platformManifest), { ok: true, value: minimal });
  assert.deepEqual(issues(parseJson('{"manifestVersion":1}', platformManifest)).map((issue) => issue.path), [
    'os', 'runtime', 'helper', 'shell', 'env', 'policy', 'sandbox', 'browser', 'desktop',
  ]);
});

test('[CR-06] PlatformManifest：任意值（含 undefined、NaN、Map、类的实例、空原型对象）报问题，不抛错', () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    assert.equal(platformManifest.check(anyValue(rng(seed))).ok, false, `种子 ${seed}`);
  }
  for (const odd of [undefined, null, 'text', 7, [], new Map(), Object.create(null)]) assert.equal(platformManifest.check(odd).ok, false);
});
