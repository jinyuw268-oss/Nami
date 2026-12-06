// device, api, settings Events in three areas (01 Section 3.9;08 Section 14.1): a complete and, at least, one non-qualified sample for each type,
// With a core directory.checkDraft; rules on the linkage number in the description, origin, generator, attribution to the chapter as a whole modelText fields, CR-12).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  apiAuthRejectedData, apiListenerStartedData, apiListenerStoppedData, apiSessionCreatedData, apiSessionEndedData, coreEventCatalog,
  deviceConnectedData, deviceDisconnectedData, deviceLockedOutData, devicePairedData, devicePairingClaimedData, devicePairingFailedData,
  devicePairingStartedData, deviceRenamedData, deviceRevokedData, GATEWAY_EVENTS, SETTINGS, settingsChangedData,
  type ActorRef, type EventDraft, type EventType, type Schema,
} from '../src/index.js';

const DEV = 'dev_01J0000000000000000000000A';
const PAI = 'pai_01J0000000000000000000000A';
const SSN = 'ssn_01J0000000000000000000000A';
const SYSTEM: ActorRef = { kind: 'system', module: 'gateway' };
const PHONE = '192.168.1.20';
const AGENT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';

function draftOf(type: EventType, data: unknown, corr?: string): EventDraft {
  return { type, provenance: 'observed', actor: SYSTEM, scope: {}, ...(corr === undefined ? {} : { corr }), data };
}

function issuePaths(draft: EventDraft): string[] {
  const spec = coreEventCatalog.get(draft.type);
  assert.ok(spec, `${draft.type} 没有登记`);
  const producer = spec.producers[0];
  assert.ok(producer, draft.type);
  const result = coreEventCatalog.checkDraft(draft, producer);
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

interface Case {
  readonly type: EventType;
  readonly corr?: string;
  readonly good: unknown;
  /** Examples of non-conformity: description, data, reportable problem path.*/
  readonly bad: readonly (readonly [string, unknown, string])[];
}

const CASES: readonly Case[] = [
  {
    type: 'device.pairing_started', corr: PAI,
    good: { pairingId: PAI, scope: 'device', expiresAt: 1790000300000, maxAttempts: 5 },
    bad: [
      ['缺 expiresAt', { pairingId: PAI, scope: 'device', maxAttempts: 5 }, 'data.expiresAt'],
      ['scope 现在只有 device', { pairingId: PAI, scope: 'desktop', expiresAt: 1, maxAttempts: 5 }, 'data.scope'],
      ['pairingId 前缀不对', { pairingId: DEV, scope: 'device', expiresAt: 1, maxAttempts: 5 }, 'data.pairingId'],
      ['maxAttempts 要是正整数', { pairingId: PAI, scope: 'device', expiresAt: 1, maxAttempts: 0 }, 'data.maxAttempts'],
    ],
  },
  {
    type: 'device.paired', corr: PAI,
    good: { pairingId: PAI, deviceId: DEV, name: '某某的 iPhone', scope: 'device', addr: PHONE, userAgent: AGENT },
    bad: [
      ['缺 deviceId', { pairingId: PAI, name: 'x', scope: 'device', addr: PHONE }, 'data.deviceId'],
      ['scope 取值不对', { pairingId: PAI, deviceId: DEV, name: 'x', scope: 'desktop', addr: PHONE }, 'data.scope'],
      ['名字不能为空', { pairingId: PAI, deviceId: DEV, name: '', scope: 'device', addr: PHONE }, 'data.name'],
    ],
  },
  {
    type: 'device.pairing_claimed', corr: PAI,
    good: { pairingId: PAI, name: '某某的 iPhone', addr: PHONE, userAgent: AGENT },
    bad: [
      ['缺 name', { pairingId: PAI, addr: PHONE }, 'data.name'],
      ['addr 不是字符串', { pairingId: PAI, name: 'x', addr: 20 }, 'data.addr'],
    ],
  },
  {
    type: 'device.pairing_failed', corr: PAI,
    good: { pairingId: PAI, addr: PHONE, attempts: 2, reason: 'bad_code' },
    bad: [
      ['reason 不在取值表里', { pairingId: PAI, reason: 'wrong_code' }, 'data.reason'],
      ['缺 reason', { pairingId: PAI }, 'data.reason'],
      ['attempts 不能为负', { pairingId: PAI, attempts: -1, reason: 'burned' }, 'data.attempts'],
    ],
  },
  {
    type: 'device.locked_out',
    good: { addr: PHONE, until: 1790000600000, trigger: 'pairing' },
    bad: [
      ['trigger 不在取值表里', { addr: PHONE, until: 1, trigger: 'password' }, 'data.trigger'],
      ['缺 until', { addr: PHONE, trigger: 'login_code' }, 'data.until'],
      ['缺 addr', { until: 1, trigger: 'pairing' }, 'data.addr'],
    ],
  },
  {
    type: 'device.renamed',
    good: { deviceId: DEV, name: '客厅的平板' },
    bad: [
      ['名字不能为空', { deviceId: DEV, name: '' }, 'data.name'],
      ['缺 deviceId', { name: 'x' }, 'data.deviceId'],
    ],
  },
  {
    type: 'device.revoked',
    good: { deviceId: DEV, reason: 'idle_expired' },
    bad: [
      ['reason 不在取值表里', { deviceId: DEV, reason: 'expired' }, 'data.reason'],
      ['缺 reason', { deviceId: DEV }, 'data.reason'],
    ],
  },
  {
    type: 'device.connected',
    good: { deviceId: DEV, transport: 'sse', addr: PHONE },
    bad: [
      ['transport 不在取值表里', { deviceId: DEV, transport: 'tcp', addr: PHONE }, 'data.transport'],
      ['缺 addr', { deviceId: DEV, transport: 'poll' }, 'data.addr'],
    ],
  },
  {
    type: 'device.disconnected',
    good: { deviceId: DEV, transport: 'ws', addr: PHONE },
    bad: [
      ['缺 transport', { deviceId: DEV, addr: PHONE }, 'data.transport'],
      ['deviceId 前缀不对', { deviceId: SSN, transport: 'sse', addr: PHONE }, 'data.deviceId'],
    ],
  },
  {
    type: 'api.auth_rejected',
    good: { route: 'tasks.create', reason: 'missing_credential', addr: PHONE, count: 3, listener: 'lan_plain' },
    bad: [
      ['reason 不在取值表里', { route: 'x', reason: 'forbidden', addr: PHONE, count: 1, listener: 'loopback' }, 'data.reason'],
      ['count 至少是 1', { route: 'x', reason: 'bad_host', addr: PHONE, count: 0, listener: 'loopback' }, 'data.count'],
      ['listener 不在取值表里', { route: 'x', reason: 'bad_host', addr: PHONE, count: 1, listener: 'wan' }, 'data.listener'],
      ['缺 route', { reason: 'bad_host', addr: PHONE, count: 1, listener: 'loopback' }, 'data.route'],
      ['缺 listener', { route: 'x', reason: 'revoked', addr: PHONE, count: 1 }, 'data.listener'],
    ],
  },
  {
    type: 'api.listener_started',
    good: { listener: 'lan_plain', addresses: [PHONE, '10.0.0.5'], port: 49152 },
    bad: [
      ['端口超出范围', { listener: 'loopback', addresses: ['127.0.0.1'], port: 70000 }, 'data.port'],
      ['addresses 不是数组', { listener: 'loopback', addresses: '127.0.0.1', port: 8080 }, 'data.addresses'],
      ['listener 不在取值表里', { listener: 'lan', addresses: [], port: 8080 }, 'data.listener'],
    ],
  },
  {
    type: 'api.listener_stopped',
    good: { listener: 'lan_plain', reason: 'auto_off' },
    bad: [
      ['reason 不在取值表里', { listener: 'lan_plain', reason: 'timeout' }, 'data.reason'],
      ['缺 listener', { reason: 'user' }, 'data.listener'],
    ],
  },
  {
    type: 'api.session_created',
    good: { sessionId: SSN, holder: 'window', addr: '127.0.0.1' },
    bad: [
      ['holder 不在取值表里', { sessionId: SSN, holder: 'tab', addr: '127.0.0.1' }, 'data.holder'],
      ['sessionId 前缀不对', { sessionId: DEV, holder: 'shell', addr: '127.0.0.1' }, 'data.sessionId'],
      ['缺 addr', { sessionId: SSN, holder: 'standalone' }, 'data.addr'],
    ],
  },
  {
    type: 'api.session_ended',
    good: { sessionId: SSN, reason: 'evicted' },
    bad: [
      ['reason 不在取值表里', { sessionId: SSN, reason: 'expired' }, 'data.reason'],
      ['缺 sessionId', { reason: 'logout' }, 'data.sessionId'],
    ],
  },
  {
    type: 'settings.changed',
    good: { key: 'lan.port', value: 49152 },
    bad: [
      ['键不在 08 第 6.7 节的表里', { key: 'lan.unknown', value: 1 }, 'data.key'],
      ['缺 value', { key: 'lan.port' }, 'data.value'],
      ['value 要能写成 JSON', { key: 'lan.port', value: undefined }, 'data.value'],
    ],
  },
];

// Note: Relation number rules, generator, attribution, etc., across the board (in United States dollars)EventTypeSpec.modelText Not alone.CR-12).
const CORR_RULES: ReadonlyMap<string, 'required' | 'optional' | 'none'> = new Map([
  ['device.pairing_started', 'required'], ['device.paired', 'required'], ['device.pairing_claimed', 'required'],
  ['device.pairing_failed', 'optional'],
]);

const SCHEMAS: ReadonlyMap<string, Schema<unknown>> = new Map<string, Schema<unknown>>([
  ['device.pairing_started', devicePairingStartedData], ['device.paired', devicePairedData],
  ['device.pairing_claimed', devicePairingClaimedData], ['device.pairing_failed', devicePairingFailedData],
  ['device.locked_out', deviceLockedOutData], ['device.renamed', deviceRenamedData], ['device.revoked', deviceRevokedData],
  ['device.connected', deviceConnectedData], ['device.disconnected', deviceDisconnectedData],
  ['api.auth_rejected', apiAuthRejectedData], ['api.listener_started', apiListenerStartedData],
  ['api.listener_stopped', apiListenerStoppedData], ['api.session_created', apiSessionCreatedData],
  ['api.session_ended', apiSessionEndedData], ['settings.changed', settingsChangedData],
]);

test('[I-02] gateway 领域登记了 15 种类型，样例一种不少', () => {
  const expected = CASES.map((c) => c.type).sort();
  assert.equal(expected.length, 15);
  assert.deepEqual(GATEWAY_EVENTS.map((spec) => spec.type), expected);
  assert.deepEqual([...SCHEMAS.keys()].sort(), expected);
});

test('[I-02] gateway 每种类型的说明：归 08、产生者 gateway、observed、没有任务范围、不引用大块内容、要等落盘', () => {
  for (const c of CASES) {
    assert.deepEqual(coreEventCatalog.get(c.type), {
      type: c.type, v: 1, owner: '08', producers: ['gateway'], provenance: ['observed'], scope: [],
      corr: CORR_RULES.get(c.type) ?? 'none', payload: SCHEMAS.get(c.type), modelText: [], blobs: 'none', durable: true,
    }, c.type);
  }
});

test('[I-02] gateway 每种类型的完整样例都合格', () => {
  for (const c of CASES) {
    const draft = draftOf(c.type, c.good, c.corr);
    const spec = coreEventCatalog.get(c.type);
    assert.ok(spec, c.type);
    const producer = spec.producers[0];
    assert.ok(producer, c.type);
    assert.deepEqual(coreEventCatalog.checkDraft(draft, producer), { ok: true, value: draft }, c.type);
  }
});

test('[I-02] gateway 每种类型至少一份不合格的样例，问题报在对应字段上', () => {
  for (const c of CASES) {
    assert.ok(c.bad.length >= 1, c.type);
    for (const [note, data, path] of c.bad) {
      assert.ok(issuePaths(draftOf(c.type, data, c.corr)).includes(path), `${c.type}：${note}应报 ${path}`);
    }
  }
});

test('[I-02] 配对相关的事件带 corr（pairingId）：不带要报 corr', () => {
  for (const c of CASES.filter((item) => CORR_RULES.get(item.type) === 'required')) {
    assert.deepEqual(issuePaths(draftOf(c.type, c.good)), ['corr'], c.type);
  }
});

test('[I-02] 其余事件不带 corr：带了要报 corr；配对失败事件的 corr 可有可无（没有进行中的配对时没有 pairingId）', () => {
  for (const c of CASES.filter((item) => !CORR_RULES.has(item.type))) {
    assert.deepEqual(issuePaths(draftOf(c.type, c.good, PAI)), ['corr'], c.type);
  }
  assert.deepEqual(issuePaths(draftOf('device.pairing_failed', { reason: 'expired' })), []);
  assert.deepEqual(issuePaths(draftOf('device.pairing_failed', { reason: 'expired' }, PAI)), []);
});

test('[I-02] 这些事件不是模型自述、也不是外部报告，产生者只有 gateway：来源性质写 model 或别的模块来写都要报', () => {
  const draft = draftOf('device.renamed', { deviceId: DEV, name: 'x' });
  assert.deepEqual(issuePaths({ ...draft, provenance: 'model' }), ['provenance']);
  assert.deepEqual(issuePaths({ ...draft, provenance: 'external' }), ['provenance']);
  assert.equal(coreEventCatalog.checkDraft(draft, 'orchestrator').ok, false);
});

test('[I-02] 可选字段可以不写：配对失败的 pairingId、addr、attempts；配对确认的 userAgent', () => {
  assert.deepEqual(issuePaths(draftOf('device.pairing_failed', { reason: 'denied' }, PAI)), []);
  assert.deepEqual(issuePaths(draftOf('device.pairing_claimed', { pairingId: PAI, name: 'x', addr: PHONE }, PAI)), []);
  assert.deepEqual(issuePaths(draftOf('device.paired', { pairingId: PAI, deviceId: DEV, name: 'x', scope: 'device', addr: PHONE }, PAI)), []);
});

test('[I-02] 配对失败的取值表：08 第 14.1 节的 7 个原因都认', () => {
  for (const reason of ['bad_code', 'expired', 'burned', 'denied', 'confirm_timeout', 'cancelled', 'phone_gone']) {
    assert.deepEqual(issuePaths(draftOf('device.pairing_failed', { pairingId: PAI, reason }, PAI)), [], reason);
  }
});

test('[1-13] api.auth_rejected：10 个拒绝原因都认，汇总条（addr 为空）合格', () => {
  const reasons = [
    'missing_credential', 'invalid_credential', 'expired', 'revoked', 'insufficient_scope', 'bad_host', 'bad_origin', 'wrong_listener',
    'not_private_address', 'rate_limited',
  ];
  for (const reason of reasons) {
    assert.deepEqual(issuePaths(draftOf('api.auth_rejected', { route: 'unmatched', reason, addr: PHONE, count: 1, listener: 'loopback' })), [], reason);
  }
  const summary = { route: 'unmatched', reason: 'rate_limited', count: 41, listener: 'lan_plain' };
  assert.deepEqual(issuePaths(draftOf('api.auth_rejected', summary)), []);
});

test('[1-13] api.auth_rejected：数据里不得带凭据、请求头、路径查询串等（不认识的字段报错）', () => {
  const base = { route: 'tasks.create', reason: 'invalid_credential', addr: PHONE, count: 1, listener: 'loopback' };
  assert.deepEqual(issuePaths(draftOf('api.auth_rejected', { ...base, authorization: 'x' })), ['data.authorization']);
  assert.deepEqual(issuePaths(draftOf('api.auth_rejected', { ...base, headers: {} })), ['data.headers']);
});

test('[I-17] 事件里没有配对码、令牌、登录码的位置：带了就是不认识的字段', () => {
  const started = { pairingId: PAI, scope: 'device', expiresAt: 1, maxAttempts: 5 };
  assert.deepEqual(issuePaths(draftOf('device.pairing_started', { ...started, code: '12345678' }, PAI)), ['data.code']);
  const paired = { pairingId: PAI, deviceId: DEV, name: 'x', scope: 'device', addr: PHONE };
  assert.deepEqual(issuePaths(draftOf('device.paired', { ...paired, token: 'x' }, PAI)), ['data.token']);
  assert.deepEqual(issuePaths(draftOf('api.session_created', { sessionId: SSN, holder: 'window', addr: '127.0.0.1', token: 'x' })), ['data.token']);
});

test('[I-02] 监听与会话的取值表：监听种类、关闭原因、持有者、结束原因都认 08 第 14.1 节写的', () => {
  for (const reason of ['user', 'service_stopping', 'error', 'auto_off']) {
    assert.deepEqual(issuePaths(draftOf('api.listener_stopped', { listener: 'loopback', reason })), [], reason);
  }
  for (const reason of ['logout', 'evicted', 'service_stopping']) {
    assert.deepEqual(issuePaths(draftOf('api.session_ended', { sessionId: SSN, reason })), [], reason);
  }
  for (const holder of ['window', 'shell', 'standalone']) {
    assert.deepEqual(issuePaths(draftOf('api.session_created', { sessionId: SSN, holder, addr: '127.0.0.1' })), [], holder);
  }
  for (const reason of ['user', 'idle_expired', 'self']) {
    assert.deepEqual(issuePaths(draftOf('device.revoked', { deviceId: DEV, reason })), [], reason);
  }
});

test('[I-02] settings.changed：api/ 的 SETTINGS 表里的键都认（键随 08 第 6.7 节的表走，事件不另列），值是任意 JSON（数、布尔、null、数组）', () => {
  const values: readonly unknown[] = [49152, true, 30, null, false, ['vault-notes']];
  for (const [i, key] of Object.keys(SETTINGS).entries()) {
    assert.deepEqual(issuePaths(draftOf('settings.changed', { key, value: values[i % values.length] })), [], key);
  }
  assert.deepEqual(issuePaths(draftOf('settings.changed', { key: 'lan.autoOffMinutes', value: { nested: [1, 'a', null] } })), []);
});
