import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PATH_VARIABLES, parseJson, policyPlatformData, type PolicyPlatformData, type SchemaIssue } from '../src/index.js';
import { ACTION_CATEGORIES, APP_STRICTNESS_LEVELS } from '../src/vocabulary.js';
import { anyValue, rng } from './support/random.js';

function issues(result: { ok: boolean; issues?: readonly SchemaIssue[] }): readonly SchemaIssue[] {
  return result.ok ? [] : result.issues ?? [];
}

// The values are neutral: check:platform, check:tests Yeah.packages/The source code below and the amount of text associated with the test stop system, macOS The real value is packaging/Lee P1-19 (the remainder)
const sample: PolicyPlatformData = {
  commandRules: [
    { program: 'demo-wipe', args: ['erase*'], category: 'catastrophic', keyArity: 2 },
    { program: 'demo-launch', category: 'system_config', keyArity: 1 },
    { program: 'demo-fetch', category: 'program_install', keyArity: 2, impliesSites: ['registry.example.com'] },
  ],
  credentialPaths: ['${home}/.demo-keys', '${dataDir}/secrets'],
  systemConfigPaths: ['${home}/.demo-login-items'],
  appCatalog: [
    { appId: 'com.example.terminal', strictness: 'never', why: '能运行命令，等于绕过命令沙箱' },
    { appId: 'com.example.mail', strictness: 'outward', why: '能对外发信' },
  ],
  safeShortcuts: ['Primary+C', 'Primary+V', 'Tab'],
};

const FIELDS = ['commandRules', 'credentialPaths', 'systemConfigPaths', 'appCatalog', 'safeShortcuts'] as const;

test('[CR-03] PolicyPlatformData：五项都是空数组（06b 的 macOS 示例）和各项都有的样例都合格，原样返回', () => {
  const empty: PolicyPlatformData = { commandRules: [], credentialPaths: [], systemConfigPaths: [], appCatalog: [], safeShortcuts: [] };
  assert.deepEqual(policyPlatformData.check(empty), { ok: true, value: empty });
  assert.deepEqual(policyPlatformData.check(sample), { ok: true, value: sample });
  assert.equal(policyPlatformData.name, 'PolicyPlatformData');
});

test('[CR-03] PolicyPlatformData：五项缺哪个报哪个；多出的键、appCatalog 条目里多出的键都报', () => {
  for (const field of FIELDS) {
    const broken: Record<string, unknown> = { ...sample };
    delete broken[field];
    assert.deepEqual(issues(policyPlatformData.check(broken)), [{ path: field, message: '缺少必填字段' }], field);
  }
  assert.deepEqual(issues(policyPlatformData.check({ ...sample, sensitiveReadDeny: [] })), [{ path: 'sensitiveReadDeny', message: '不认识的字段' }]);
  const entry = { appId: 'com.example.app', strictness: 'normal', why: '原因' };
  assert.deepEqual(issues(policyPlatformData.check({ ...sample, appCatalog: [{ ...entry, extra: 1 }] })), [{ path: 'appCatalog[0].extra', message: '不认识的字段' }]);
});

// After completely untying the sandbox, only the sentencing chamber is left.06b Section 9 "policy"Article 1: catastrophic, payment Two types of shape to write in, no fields.
test('[CR-03] commandRules：catastrophic、payment 的规则能写全——同一程序多条、args 逐个对位带 *、同类别不同键长、各带 impliesSites', () => {
  const rules: PolicyPlatformData['commandRules'] = [
    { program: 'demo-wipe', args: ['erase*'], category: 'catastrophic', keyArity: 2 },
    { program: 'demo-wipe', args: ['secure*', '*'], category: 'catastrophic', keyArity: 3 },
    { program: 'demo-format', category: 'catastrophic', keyArity: 1 },
    { program: 'demo-pay', args: ['*', 'checkout'], category: 'payment', keyArity: 3, impliesSites: ['pay.example.com', 'bank.example.com'] },
    { program: 'demo-pay', category: 'payment', keyArity: 1 },
  ];
  assert.deepEqual(policyPlatformData.check({ ...sample, commandRules: rules }), { ok: true, value: { ...sample, commandRules: rules } });
});

test('[CR-03] commandRules：keyArity 数程序名所以不小于 1；args、impliesSites 可以不写；空的程序名和主机名不合格', () => {
  const rule = { program: 'demo-wipe', category: 'catastrophic', keyArity: 2 };
  const check = (change: Record<string, unknown>): readonly SchemaIssue[] => issues(policyPlatformData.check({ ...sample, commandRules: [{ ...rule, ...change }] }));
  assert.deepEqual(check({}), []);
  assert.deepEqual(check({ keyArity: 1, args: [], impliesSites: [] }), []);
  assert.deepEqual(check({ keyArity: 0 }), [{ path: 'commandRules[0].keyArity', message: '应不小于 1' }]);
  assert.deepEqual(check({ keyArity: 1.5 }), [{ path: 'commandRules[0].keyArity', message: '应为整数，实际是数' }]);
  assert.deepEqual(check({ program: '' }), [{ path: 'commandRules[0].program', message: '长度应不少于 1' }]);
  assert.deepEqual(check({ impliesSites: [''] }), [{ path: 'commandRules[0].impliesSites[0]', message: '长度应不少于 1' }]);
  assert.deepEqual(check({ argv: ['x'] }), [{ path: 'commandRules[0].argv', message: '不认识的字段' }]);
  for (const key of ['program', 'category', 'keyArity']) {
    const broken: Record<string, unknown> = { ...rule };
    delete broken[key];
    assert.deepEqual(issues(policyPlatformData.check({ ...sample, commandRules: [broken] })), [{ path: `commandRules[0].${key}`, message: '缺少必填字段' }], key);
  }
});

// Independent copy from 05 Section 3.3 ActionCategory The type blocks, not taken from the code: the wrong copy or the document changed.
const DOC_CATEGORIES = [
  'collab', 'internal', 'self_permission', 'product_protected', 'fs_read', 'fs_write', 'fs_delete', 'discard_changes',
  'fs_outside', 'auto_exec_config', 'catastrophic', 'sandbox_escape', 'cmd', 'cmd_opaque', 'program_install', 'net_direct',
  'app_automation', 'secrets', 'system_config', 'site', 'download', 'download_program', 'browse', 'credential_entry', 'send', 'publish',
  'submit', 'payment', 'mcp_connect', 'mcp_read', 'mcp_write', 'plugin_tool', 'desktop_observe', 'desktop_input', 'desktop_app', 'unknown',
];

test('[CR-03] ActionCategory：05 第 3.3 节的 36 个类别都认；不认识的报在那一条规则的 category 上', () => {
  assert.equal(DOC_CATEGORIES.length, 36);
  assert.equal(new Set(DOC_CATEGORIES).size, 36);
  assert.deepEqual([...ACTION_CATEGORIES].sort(), [...DOC_CATEGORIES].sort());
  for (const category of DOC_CATEGORIES) {
    assert.equal(policyPlatformData.check({ ...sample, commandRules: [{ program: 'demo-run', category, keyArity: 1 }] }).ok, true, category);
  }
  for (const wrong of ['', 'Cmd', 'FS_READ', 'fs-read', 'fs_read ', 'catastrophe']) {
    const found = issues(policyPlatformData.check({ ...sample, commandRules: [{ program: 'demo-run', category: wrong, keyArity: 1 }] }));
    assert.deepEqual(found.map((issue) => issue.path), ['commandRules[0].category'], JSON.stringify(wrong));
    assert.match(found[0]?.message ?? '', /05 第 3\.3 节/);
  }
});

test('[CR-03] AppStrictness：05 第 10.2 节的四级都认；appCatalog 缺 why、级别不对、标识为空都不合格', () => {
  const levels = ['never', 'every_action', 'outward', 'normal'];
  assert.deepEqual([...APP_STRICTNESS_LEVELS].sort(), [...levels].sort());
  const entry = { appId: 'com.example.app', strictness: 'normal', why: '原因' };
  const check = (change: Record<string, unknown>): readonly SchemaIssue[] => issues(policyPlatformData.check({ ...sample, appCatalog: [{ ...entry, ...change }] }));
  for (const strictness of levels) assert.deepEqual(check({ strictness }), [], strictness);
  assert.deepEqual(check({ strictness: 'strict' }), [
    { path: 'appCatalog[0].strictness', message: '应为 "never"、"every_action"、"outward"、"normal" 之一，实际是字符串' },
  ]);
  assert.deepEqual(check({ appId: '' }), [{ path: 'appCatalog[0].appId', message: '长度应不少于 1' }]);
  assert.deepEqual(check({ why: '' }), [{ path: 'appCatalog[0].why', message: '长度应不少于 1' }]);
  const broken: Record<string, unknown> = { ...entry };
  delete broken['why'];
  assert.deepEqual(issues(policyPlatformData.check({ ...sample, appCatalog: [broken] })), [{ path: 'appCatalog[0].why', message: '缺少必填字段' }]);
});

test('[CR-03] 路径里的变量：五个都认；拼错、大小写不对、没写完、多空格都不认；路径不许为空', () => {
  assert.deepEqual([...PATH_VARIABLES], ['home', 'tmp', 'dataDir', 'appRoot', 'scratch']);
  const withPaths = (path: string): unknown => ({ ...sample, credentialPaths: [path], systemConfigPaths: [path] });
  for (const good of ['${home}/.demo', '${tmp}', '${dataDir}/secrets', '${appRoot}', '${scratch}/x', '${home}/${scratch}', 'plain/dir', 'dir with space/x']) {
    assert.equal(policyPlatformData.check(withPaths(good)).ok, true, good);
  }
  for (const bad of ['${hmoe}/.demo', '${HOME}/x', '${home', '${}', '${ home }/x', '${home}${nope}']) {
    const found = issues(policyPlatformData.check(withPaths(bad)));
    assert.deepEqual(found.map((issue) => issue.path), ['credentialPaths[0]', 'systemConfigPaths[0]'], bad);
    assert.match(found[0]?.message ?? '', /\$\{home\}、\$\{tmp\}、\$\{dataDir\}、\$\{appRoot\}、\$\{scratch\}/);
  }
  assert.deepEqual(issues(policyPlatformData.check({ ...sample, credentialPaths: [''] })), [{ path: 'credentialPaths[0]', message: '长度应不少于 1' }]);
});

test('[CR-03] PolicyPlatformData：JSON 文本经 parseJson 往返相等；坏文本报问题', () => {
  assert.deepEqual(parseJson(JSON.stringify(sample), policyPlatformData), { ok: true, value: sample });
  assert.deepEqual(issues(parseJson('{"commandRules":[]', policyPlatformData)), [{ path: '', message: '不是合法的 JSON' }]);
});

test('[CR-06] PolicyPlatformData：任意值（含 undefined、NaN、Map、类的实例）报问题，不抛错', () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    assert.equal(policyPlatformData.check(anyValue(rng(seed))).ok, false, `种子 ${seed}`);
  }
});
