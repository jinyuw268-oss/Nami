// plugin* The present document was not edited before being sent to the United Nations translation services.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coreEventCatalog, type EventDraft, type EventType } from '../src/index.js';

const HASH = 'c'.repeat(64);
const STAMP = { assemblyRevision: 7, assemblyHash: HASH };
const REF = { plugin: 'com.example.crm', version: '1.2.0' };
const GRANTED = [
  { id: 'events.read', domains: ['task', 'ext.com.example.crm'], grantedAt: 1000 },
  { id: 'models.call', models: [{ providerId: 'deepseek', modelId: 'deepseek-chat' }], dailyLimitMicros: 2_000_000, dailyLimitCurrency: 'USD', grantedAt: 1000 },
  { id: 'workspace.read', grantedAt: 1000 },
];
const ASSEMBLY = {
  stamp: STAMP,
  plugins: { 'com.example.crm': { version: '1.2.0', manifestHash: HASH, trust: 'third_party', granted: GRANTED, enabled: true } },
  slots: { models: 'com.example.crm' },
};

function draft(type: EventType, data: unknown): EventDraft {
  return { type, provenance: 'observed', actor: { kind: 'user' }, scope: {}, data };
}

function issuePaths(type: EventType, data: unknown): string[] {
  const result = coreEventCatalog.checkDraft(draft(type, data), 'kernel');
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

const VALID: readonly (readonly [EventType, Record<string, unknown>])[] = [
  ['plugin.installed', {
    ...REF, ...STAMP, manifestHash: HASH, trust: 'third_party', capabilities: GRANTED, packageDigest: HASH, optional: ['workspace.read'],
    contributes: [{ kind: 'point', point: 'tool', id: 'crm-tools', version: 1, title: '客户管理工具', meta: { tools: 3 } }, { kind: 'slot', slot: 'models', version: 1 }],
    source: { kind: 'tgz', name: 'crm-1.2.0.tgz' }, previousVersion: '1.1.0', confirmedVia: 'shell_dialog',
  }],
  ['plugin.uninstalled', { ...REF, ...STAMP, manifestHash: HASH, trust: 'trusted', capabilities: [], dataRemoved: true, confirmedVia: 'terminal' }],
  ['plugin.permissions_changed', { ...REF, ...STAMP, capabilities: GRANTED, trust: 'trusted', added: ['models.call'], removed: [], trustFrom: 'third_party', confirmedVia: 'shell_dialog' }],
  ['plugin.activated', { ...REF, slots: ['models'], points: [{ point: 'tool', id: 'crm-tools' }], trust: 'third_party', protocol: 1, attempt: 1 }],
  ['plugin.failed', { ...REF, stage: 'running', kind: 'crashed', error: { message: '进程退出', exitCode: 1 }, attempt: 2, restartAt: 5000 }],
  ['plugin.slot_replaced', {
    ...STAMP, slot: 'models', from: { plugin: 'builtin.models', version: '0.1.0', trust: 'builtin' }, to: { ...REF, trust: 'trusted' },
    protected: false, effective: 'next_start', confirmedVia: 'shell_dialog',
  }],
  ['plugin.capability_denied', { ...REF, capability: 'secrets.own', method: 'host.secrets.get', target: 'ext.com.example.crm/token', count: 3, firstAt: 4000 }],
  ['plugin.enabled', { ...REF, ...STAMP, reason: 'user' }],
  ['plugin.disabled', { ...REF, ...STAMP, reason: 'crash_loop' }],
  ['plugin.stopped', { ...REF, reason: 'service_stopping' }],
  ['plugin.settings_changed', { ...REF, ...STAMP, values: { region: 'cn', pageSize: 20, verbose: false } }],
  ['plugin.assembly_drift', {
    file: { revision: 8, hash: HASH, source: 'data_dir' }, recorded: { revision: 7, hash: 'd'.repeat(64) },
    held: [{ plugin: 'com.example.crm', what: 'trust' }, { slot: 'models', what: 'slot' }],
  }],
  ['plugin.assembly_accepted', { stamp: STAMP, assembly: ASSEMBLY, accepted: [], confirmedVia: 'shell_dialog' }],
];

test('[I-02] plugin：13 种类型的完整样例都合乎目录，都只由 kernel 写', () => {
  for (const [type, data] of VALID) {
    assert.deepEqual(issuePaths(type, data), [], type);
    assert.equal(coreEventCatalog.checkDraft(draft(type, data), 'runtime').ok, false, type);
  }
  assert.deepEqual(VALID.map(([type]) => type).sort(), coreEventCatalog.types.filter((t) => t.startsWith('plugin.')));
  assert.deepEqual(issuePaths('plugin.assembly_drift', { file: { revision: 1, hash: HASH, source: 'cli' }, recorded: null, held: [] }), []);
});

test('[I-02] plugin：缺 AssemblyStamp、摘要写法不对、取值表之外的都不合格', () => {
  const [installed] = VALID;
  assert.ok(installed);
  const { assemblyHash: _dropped, ...noHash } = installed[1];
  assert.deepEqual(issuePaths('plugin.installed', noHash), ['data.assemblyHash']);
  assert.deepEqual(issuePaths('plugin.installed', { ...installed[1], packageDigest: 'sha256:abc' }), ['data.packageDigest']);
  assert.deepEqual(issuePaths('plugin.installed', { ...installed[1], source: { kind: 'git', name: 'x' } }), ['data.source.kind']);
  assert.deepEqual(issuePaths('plugin.stopped', { ...REF, reason: 'paused' }), ['data.reason']);
  assert.deepEqual(issuePaths('plugin.failed', { ...REF, stage: 'running', kind: 'oom', error: { message: 'x' }, attempt: 1 }), ['data.kind']);
  assert.deepEqual(issuePaths('plugin.failed', { ...REF, stage: 'verify', kind: 'integrity_mismatch', error: { message: 'x' }, attempt: 1 }), ['data.kind']);
  assert.deepEqual(issuePaths('plugin.disabled', { ...REF, ...STAMP, reason: 'integrity' }), ['data.reason']);
  assert.deepEqual(issuePaths('plugin.activated', { ...REF, slots: [], points: [], trust: 'sandboxed', attempt: 1 }), ['data.trust']);
  assert.deepEqual(issuePaths('plugin.slot_replaced', { ...STAMP, slot: 'ui', from: REF, to: REF, protected: true, effective: 'next_start', confirmedVia: 'terminal' }),
    ['data.slot', 'data.from.trust', 'data.to.trust']);
});

test('[I-02] 能力：8 种写法都认（fs.read、fs.write、net、process.spawn、native.load 已去掉，02 Z-212）；models.call 设了每日额度就要写币种；GrantedCapability 要有 grantedAt', () => {
  const caps = [
    { id: 'events.read', domains: ['*'] }, { id: 'events.write' }, { id: 'blobs.read', domains: ['task'] }, { id: 'secrets.own' },
    { id: 'models.call' }, { id: 'tasks.create' }, { id: 'workspace.read' }, { id: 'workspace.write' },
  ];
  const withStamp = { ...REF, ...STAMP, trust: 'third_party', added: [], removed: [] };
  assert.deepEqual(issuePaths('plugin.permissions_changed', { ...withStamp, capabilities: caps.map((cap) => ({ ...cap, grantedAt: 1 })) }), []);
  assert.deepEqual(issuePaths('plugin.permissions_changed', { ...withStamp, capabilities: [{ id: 'models.call', dailyLimitMicros: 5, grantedAt: 1 }] }), ['data.capabilities[0]']);
  assert.deepEqual(issuePaths('plugin.permissions_changed', { ...withStamp, capabilities: [{ id: 'tasks.create' }] }), ['data.capabilities[0].grantedAt']);
  for (const id of ['fs.read', 'fs.write', 'net', 'process.spawn', 'native.load']) {
    assert.deepEqual(issuePaths('plugin.permissions_changed', { ...withStamp, capabilities: [], added: [id] }), ['data.added[0]'], id);
  }
  assert.notDeepEqual(issuePaths('plugin.permissions_changed', { ...withStamp, capabilities: [{ id: 'workspace.read', paths: ['/w'], grantedAt: 1 }] }), []);
  assert.deepEqual(issuePaths('plugin.permissions_changed', { ...withStamp, capabilities: [], added: ['camera'] }), ['data.added[0]']);
  assert.deepEqual(issuePaths('plugin.capability_denied', { ...REF, capability: 'none', method: 'host.x', count: 1, firstAt: 1 }), []);
});

test('[I-16] plugin.assembly_accepted：assembly 照 RecordedAssembly 的形状，插件只有第三方的信任等级，位置要是 SlotId', () => {
  const bad = { ...ASSEMBLY, plugins: { 'com.example.crm': { version: '1.2.0', manifestHash: HASH, trust: 'builtin', granted: [], enabled: true } } };
  assert.deepEqual(issuePaths('plugin.assembly_accepted', { stamp: STAMP, assembly: bad, accepted: [], confirmedVia: 'shell_dialog' }),
    ['data.assembly.plugins["com.example.crm"].trust']);
  const badSlot = { ...ASSEMBLY, slots: { ui: 'com.example.crm' } };
  assert.deepEqual(issuePaths('plugin.assembly_accepted', { stamp: STAMP, assembly: badSlot, accepted: [], confirmedVia: 'shell_dialog' }), ['data.assembly.slots.ui']);
});
