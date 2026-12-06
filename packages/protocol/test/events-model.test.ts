// model, usage, provider, secret Events in four areas (01 Section 3.3; 03 Section 5.2, 8.3, 8.3, 10.2, 11, 12, 15.2; 10 Section 4.4, 13.2)
// A complete sample of eligibility for each type, an unqualified sample; required connection, connection number, large reference checked by description.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  coreEventCatalog, modelOutputDeltaData, protocolId, providerConnectionTestedData, secretSlot,
  type ContextIncludes, type CostEstimate, type EventDraft, type ModelCapabilities, type ModelEventData, type SentParams, type Usage,
} from '../src/index.js';

type ModelType = keyof ModelEventData;

const MDL = 'mdl_01J0000000000000000000000A';
const MDL2 = 'mdl_01J0000000000000000000000B';
const AGT = 'agt_01J0000000000000000000000A';
const TSK = 'tsk_01J0000000000000000000000A';
const TCL = 'tcl_01J0000000000000000000000A';
const MCP = 'mcp_01J0000000000000000000000A';
const DEV = 'dev_01J0000000000000000000000A';
const HASH = '0123456789abcdef'.repeat(4);
const HASH2 = 'fedcba9876543210'.repeat(4);
const BLOB = { hash: HASH, size: 128, mime: 'application/json' };
const BLOB2 = { hash: HASH2, size: 2048, mime: 'application/json' };
const T0 = 1_762_000_000_000;
const REF = { providerId: 'deepseek', modelId: 'deepseek-flash' };

const USAGE: Usage = { input: 1200, output: 300, cacheRead: 200, cacheWrite: 0, reasoning: 40, quality: 'reported' };
const COST: CostEstimate = {
  amountMicros: 4560, currency: 'USD',
  priceRef: { kind: 'catalog', sourceId: 'models.dev', version: '2026-11-10', fetchedAt: T0, tier: 0 },
  lines: [{ item: 'input', tokens: 1000, perMTok: 3_000_000 }, { item: 'cacheRead', tokens: 200, perMTok: 300_000 }],
  assumptions: ['缓存读取没有单独价格，按输入价计'],
};

const SAMPLES: ModelEventData = {
  'model.call_started': {
    callId: MDL, modelRef: REF, wireFormat: 'anthropic_messages', purpose: 'step',
    input: { manifest: BLOB, wire: BLOB2, includes: { instructions: [12], messages: [], reports: [], notices: ['nudge_finish'] }, estInputTokens: 1500 },
    redactions: 0, attempt: 2, retryOf: MDL2,
    params: { maxOutputTokens: 8192, reasoningEffort: 'high', toolChoice: 'auto', tools: 3, images: 0, dropped: ['temperature'], unverified: [] },
    timeouts: { connectMs: 15_000, noResponseMs: 60_000, firstOutputMs: 600_000, totalMs: 3_600_000 }, endpointHost: 'api.deepseek.com',
  },
  'model.output_started': { callId: MDL, latencyMs: 820 },
  'model.output_delta': { callId: MDL, channel: 'text', part: 0, offset: 0, text: { modelText: '好的' }, firstAt: T0, lastAt: T0 + 240 },
  'model.output_stalled': { callId: MDL, lastDataAt: T0 },
  'model.output_resumed': { callId: MDL },
  'model.call_finished': {
    callId: MDL, stopReason: 'tool_calls', providerStopReason: 'tool_use', usage: USAGE, response: BLOB, textLength: 42,
    toolCalls: [{ toolCallId: TCL, providerCallId: 'call_1', name: 'write_file', status: 'ok' }],
  },
  'model.call_failed': {
    callId: MDL, stage: 'stream', kind: 'network', message: '连接被重置', retryable: true, willRetry: true,
    requestId: 'req-42', partial: { textLength: 10, toolCallsStarted: 0 },
  },
  'model.retry_scheduled': { callId: MDL, attempt: 2, delayMs: 1000, reason: 'network', retryAt: T0 + 1000 },
  'model.retry_abandoned': { callId: MDL, reason: 'service_restart' },
  'usage.recorded': {
    callId: MDL, agentId: AGT, tokens: { input: 1200, output: 300, cacheRead: 200, cacheWrite: 0, reasoning: 40 }, cost: COST,
    modelRef: REF, purpose: 'step', quality: 'reported',
  },
  'usage.budget_set': { rootTaskId: TSK, limitMicros: 50_000_000, currency: 'CNY', warnPermille: 800, fxRates: { USD: 7_100_000 }, cleared: false },
  'usage.budget_reached': { rootTaskId: TSK, limitMicros: 50_000_000, currency: 'CNY', spentMicros: 50_120_000, lastCallId: MDL },
  'usage.budget_warned': { rootTaskId: TSK, limitMicros: 50_000_000, currency: 'CNY', spentMicros: 40_010_000 },
  'usage.price_table_updated': { source: 'models.dev', version: '2026-11-10', fetchedAt: T0, table: BLOB, entries: 812 },
  'provider.configured': {
    providerId: 'deepseek', displayName: 'DeepSeek', kind: 'cloud', enabled: true, origin: { catalog: 'deepseek', catalogVersion: '2026.11.1' },
    brand: 'deepseek', defaultAvatar: 'builtin.deepseek', wireFormat: 'anthropic_messages', baseUrl: 'https://api.deepseek.com/anthropic',
    auth: { scheme: 'api_key', secretSlot: 'provider:deepseek' }, compat: { anthropicVersion: null, extraHeaders: {}, authHeader: { custom: 'x-custom-auth' } },
    timeouts: { noResponseMs: 90_000 }, retry: { rate_limit: { max: 3, delaysMs: [5000, 15_000, 45_000] }, jitterPermille: 200 },
    models: [{
      modelId: 'deepseek-flash', displayName: 'DeepSeek Flash', aliases: ['flash'], enabled: true,
      caps: {
        catalog: { contextWindow: 1_000_000, input: { images: true, imageTypes: ['image/png'] }, tools: { supported: true, parallel: true, choice: true } },
        discovered: { maxOutputTokens: 384_000, at: T0 },
        user: { reasoning: { supported: true, canTurnOff: true, efforts: ['high', 'max'], streams: 'full', replay: 'all_turns' } },
      },
    }],
    configHash: HASH,
  },
  'provider.removed': { providerId: 'deepseek' },
  'provider.connection_tested': {
    providerId: 'deepseek', modelId: 'deepseek-flash', configHash: HASH, at: T0, usage: USAGE, cost: null,
    results: {
      stream: { outcome: 'pass', callIds: [MDL] },
      tools: { outcome: 'fail', callIds: [MDL, MDL2], observed: { modelText: '已记录' }, hint: '请换支持原生工具调用的模型' },
      images: { outcome: 'error', callIds: [MDL2], failure: 'capability_missing' },
    },
  },
  'provider.default_model_set': { modelRef: REF },
  'secret.set': { slot: 'provider:deepseek', fingerprint: '3fa9c2d1', setAt: T0 },
  'secret.removed': { slot: 'provider:deepseek', fingerprint: '3fa9c2d1', setAt: T0 },
  'secret.leak_blocked': {
    outlet: 'child_env', kind: 'stored', slot: 'provider:deepseek', producer: 'exec', eventType: 'sandbox.denied',
    fieldPath: 'env.DEEPSEEK_CONFIG', count: 2, firstAt: T0,
  },
};

const TYPES = Object.keys(SAMPLES).filter((key): key is ModelType => Object.hasOwn(SAMPLES, key)).sort();

const BLOBS: Partial<Record<ModelType, typeof BLOB[]>> = {
  'model.call_started': [BLOB, BLOB2], 'model.call_finished': [BLOB], 'usage.price_table_updated': [BLOB],
};

function draftOf(type: ModelType, over: Partial<EventDraft> = {}): EventDraft {
  const blobs = BLOBS[type];
  return {
    type, provenance: 'observed', actor: { kind: 'system', module: 'models' },
    scope: type === 'usage.budget_warned' ? { rootTaskId: TSK } : { agentId: AGT },
    ...(type.startsWith('model.') ? { corr: MDL } : {}), data: SAMPLES[type], ...(blobs === undefined ? {} : { blobs }), ...over,
  };
}

function producerOf(type: string): string {
  return coreEventCatalog.get(type)?.producers[0] ?? '';
}

function check(draft: EventDraft): string[] {
  const result = coreEventCatalog.checkDraft(draft, producerOf(draft.type));
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

function patch(type: ModelType, changes: Record<string, unknown>, drop: readonly string[] = []): EventDraft {
  const data = Object.fromEntries(Object.entries({ ...SAMPLES[type], ...changes }).filter(([key]) => !drop.includes(key)));
  return draftOf(type, { data });
}

test('[I-02] 阶段 2 的可选字段：能力的 imageTypes 收 WebP、GIF，params.imageFixes 记改过的图片张数，includes 记带上的附件 ref（03 Z-357；04 Z-351）', () => {
  const started = SAMPLES['model.call_started'];
  const imageFixes: SentParams['imageFixes'] = { converted: 1, resized: 2, replaced: 0 };
  assert.deepEqual(check(patch('model.call_started', { params: { ...started.params, images: 3, imageFixes } })), []);
  assert.deepEqual(check(patch('model.call_started', { params: { ...started.params, imageFixes: { converted: 1, resized: -1, replaced: 0 } } })), [
    'data.params.imageFixes.resized',
  ]);
  const includes: ContextIncludes = { ...started.input.includes, userAttachments: ['att:0123456789ab'] };
  assert.deepEqual(check(patch('model.call_started', { input: { ...started.input, includes } })), []);
  assert.deepEqual(check(patch('model.call_started', { input: { ...started.input, includes: { ...includes, userAttachments: ['报错截图.png'] } } })), [
    'data.input.includes.userAttachments[0]',
  ]);
  const imageTypes: ModelCapabilities['input']['imageTypes'] = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
  const configured = SAMPLES['provider.configured'];
  const withTypes = (types: unknown): unknown => ({
    ...configured, models: configured.models.map((m) => ({ ...m, caps: { ...m.caps, catalog: { ...m.caps.catalog, input: { images: true, imageTypes: types } } } })),
  });
  assert.deepEqual(check(draftOf('provider.configured', { data: withTypes(imageTypes) })), []);
  assert.deepEqual(check(draftOf('provider.configured', { data: withTypes(['image/bmp']) })), ['data.models[0].caps.catalog.input.imageTypes[0]']);
});

test('[I-02] Z-495：连接测试出错的那一项可以带服务商回的原话 message（字符串）', () => {
  const tested = SAMPLES['provider.connection_tested'];
  const images = { outcome: 'error', callIds: [MDL2], failure: 'quota', message: 'Insufficient Balance' };
  assert.deepEqual(check(patch('provider.connection_tested', { results: { ...tested.results, images } })), []);
  assert.deepEqual(check(patch('provider.connection_tested', { results: { ...tested.results, images: { ...images, message: 402 } } })), ['data.results.images.message']);
});

test('[I-02] Z-466：服务商配置没有“允许明文发送密钥”这一项了，带着它按不认识的字段拒', () => {
  assert.deepEqual(check(patch('provider.configured', { allowKeyOverPlainLan: true })), ['data.allowKeyOverPlainLan']);
});

test('[I-02] model、usage、provider、secret 四个领域正好 21 种，归 03；产生者、关联、大块内容、落盘照 01 第 3.3 节与 03 第 15.2 节', () => {
  const ours = coreEventCatalog.types.filter((type) => /^(model|usage|provider|secret)\./.test(type));
  assert.deepEqual(ours, TYPES);
  assert.equal(ours.length, 21);
  const summary = Object.fromEntries(ours.map((type) => {
    const spec = coreEventCatalog.get(type);
    return [type, spec === undefined ? undefined : {
      owner: spec.owner, producers: spec.producers, provenance: spec.provenance, scope: spec.scope, corr: spec.corr, blobs: spec.blobs, durable: spec.durable,
    }];
  }));
  const row = (corr: string, blobs: string, extra: Record<string, unknown> = {}) => ({
    owner: '03', producers: ['models'], provenance: ['observed'], scope: [], corr, blobs, durable: true, ...extra,
  });
  assert.deepEqual(summary, {
    'model.call_failed': row('required', 'none'),
    'model.call_finished': row('required', 'required'),
    'model.call_started': row('required', 'required'),
    'model.output_delta': row('required', 'optional', { durable: false }),
    'model.output_resumed': row('required', 'none', { durable: false }),
    'model.output_stalled': row('required', 'none', { durable: false }),
    'model.output_started': row('required', 'none'),
    'model.retry_abandoned': row('required', 'none'),
    'model.retry_scheduled': row('required', 'none'),
    'provider.configured': row('optional', 'none'),
    'provider.connection_tested': row('optional', 'optional'),
    'provider.default_model_set': row('optional', 'none'),
    'provider.removed': row('optional', 'none'),
    'secret.leak_blocked': row('optional', 'none', { producers: ['journal', 'runtime', 'gateway', 'exec'] }),
    'secret.removed': row('optional', 'none', { producers: ['secrets'] }),
    'secret.set': row('optional', 'none', { producers: ['secrets'] }),
    'usage.budget_reached': row('optional', 'none'),
    'usage.budget_set': row('optional', 'none', { producers: ['models', 'orchestrator'] }),
    'usage.budget_warned': row('optional', 'none', { scope: ['rootTaskId'] }),
    'usage.price_table_updated': row('optional', 'required'),
    'usage.recorded': row('optional', 'none'),
  });
});

test('[CR-11] model.call_started：input.estInputTokens 按发送内容的长度估算，路径一变就变，列进 volatile（Z-474）', () => {
  assert.deepEqual(coreEventCatalog.get('model.call_started')?.volatile, ['input.estInputTokens']);
});

for (const type of TYPES) {
  test(`[I-02] ${type}：完整样例合格`, () => {
    assert.deepEqual(check(draftOf(type)), []);
  });
}

const INVALID: readonly { type: ModelType; changes?: Record<string, unknown>; drop?: string[]; path: string }[] = [
  { type: 'model.call_started', drop: ['callId'], path: 'data.callId' },
  { type: 'model.output_started', changes: { latencyMs: -1 }, path: 'data.latencyMs' },
  { type: 'model.output_delta', changes: { channel: 'audio' }, path: 'data.channel' },
  { type: 'model.output_stalled', drop: ['lastDataAt'], path: 'data.lastDataAt' },
  { type: 'model.output_resumed', changes: { callId: TCL }, path: 'data.callId' },
  { type: 'model.call_finished', changes: { stopReason: 'done' }, path: 'data.stopReason' },
  { type: 'model.call_failed', changes: { kind: 'teapot' }, path: 'data.kind' },
  { type: 'model.retry_scheduled', drop: ['retryAt'], path: 'data.retryAt' },
  { type: 'model.retry_abandoned', changes: { reason: 'user' }, path: 'data.reason' },
  { type: 'usage.recorded', changes: { tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 } }, path: 'data.tokens.reasoning' },
  { type: 'usage.budget_set', changes: { limitMicros: 1.5 }, path: 'data.limitMicros' },
  { type: 'usage.budget_reached', drop: ['lastCallId'], path: 'data.lastCallId' },
  { type: 'usage.budget_warned', drop: ['spentMicros'], path: 'data.spentMicros' },
  { type: 'usage.price_table_updated', drop: ['table'], path: 'data.table' },
  { type: 'provider.configured', changes: { auth: { scheme: 'api_key' } }, path: 'data.auth.secretSlot' },
  { type: 'provider.removed', changes: { providerId: 'DeepSeek' }, path: 'data.providerId' },
  { type: 'provider.connection_tested', changes: { results: { stream: { outcome: 'pass', callIds: [] }, tools: { outcome: 'pass', callIds: [] } } }, path: 'data.results.images' },
  { type: 'provider.default_model_set', drop: ['modelRef'], path: 'data.modelRef' },
  { type: 'secret.set', changes: { slot: 'openai' }, path: 'data.slot' },
  { type: 'secret.removed', changes: { fingerprint: '3FA9C2D1EE' }, path: 'data.fingerprint' },
  { type: 'secret.leak_blocked', changes: { outlet: 'stdout' }, path: 'data.outlet' },
  { type: 'secret.leak_blocked', changes: { kind: 'proxy_credential' }, path: 'data.kind' },
];

for (const { type, changes = {}, drop = [], path } of INVALID) {
  test(`[I-02] ${type}：不合格的样例报 ${path}`, () => {
    assert.ok(check(patch(type, changes, drop)).includes(path));
  });
}

test('[I-02] 每种类型都有一份不合格的样例', () => {
  assert.deepEqual([...new Set(INVALID.map((item) => item.type))].sort(), TYPES);
});

test('[I-02] usage.budget_warned 缺必填关联 rootTaskId 报 scope.rootTaskId', () => {
  assert.deepEqual(check(draftOf('usage.budget_warned', { scope: {} })), ['scope.rootTaskId']);
});

for (const type of TYPES.filter((name) => name.startsWith('model.'))) {
  test(`[I-02] ${type}：关联号是 callId，不带 corr 报 corr`, () => {
    const { corr, ...rest } = draftOf(type);
    assert.equal(corr, MDL);
    assert.deepEqual(check(rest), ['corr']);
  });
}

test('[I-02] 引用大块内容的类型不带 blobs 报 blobs；不引用的带了也报', () => {
  assert.deepEqual(check({ ...draftOf('model.call_started'), blobs: [] }), ['blobs']);
  assert.deepEqual(check({ ...draftOf('model.call_finished'), blobs: [] }), ['blobs']);
  assert.deepEqual(check({ ...draftOf('model.output_started'), blobs: [BLOB] }), ['blobs']);
});

test('[I-02] 产生者不在名单里要报；secret.leak_blocked 四个产生模块都行', () => {
  assert.equal(coreEventCatalog.checkDraft(draftOf('model.call_started'), 'runtime').ok, false);
  for (const producer of ['journal', 'runtime', 'gateway', 'exec']) {
    assert.equal(coreEventCatalog.checkDraft(draftOf('secret.leak_blocked'), producer).ok, true);
  }
  assert.equal(coreEventCatalog.checkDraft(draftOf('secret.leak_blocked'), 'models').ok, false);
});

test('[I-11] model.call_failed：03 第 6.1 节的十七种 kind 都收；cancelReason 只在 kind=cancelled 时', () => {
  const kinds = [
    'network', 'timeout', 'rate_limit', 'overloaded', 'quota', 'auth', 'not_found', 'invalid_request', 'context_overflow', 'refused',
    'protocol', 'http', 'missing_credentials', 'config_incomplete', 'capability_missing', 'cancelled', 'interrupted',
  ];
  assert.equal(kinds.length, 17);
  for (const kind of kinds) assert.deepEqual(check(patch('model.call_failed', { kind, stage: 'prepare', willRetry: false })), [], kind);
  assert.deepEqual(check(patch('model.call_failed', { kind: 'cancelled', cancelReason: 'takeover' })), []);
  assert.ok(check(patch('model.call_failed', { kind: 'network', cancelReason: 'stop' })).includes('data'));
  assert.ok(check(patch('model.call_failed', { kind: 'cancelled', cancelReason: 'bored' })).includes('data.cancelReason'));
});

test('[I-11] model.call_started：首次尝试不带 retryOf；input 缺 includes 报路径', () => {
  assert.deepEqual(check(patch('model.call_started', { attempt: 1 }, ['retryOf'])), []);
  assert.deepEqual(check(patch('model.call_started', { attempt: 0 })), ['data.attempt']);
  const { includes, ...input } = SAMPLES['model.call_started'].input;
  assert.equal(includes.instructions.length, 1);
  assert.deepEqual(check(patch('model.call_started', { input })), ['data.input.includes']);
  assert.deepEqual(check(patch('model.call_started', { params: { ...SAMPLES['model.call_started'].params, toolChoice: { name: 'record_color' } } })), []);
});

test('[I-02] usage.recorded：连接测试与插件的调用没有 agentId；没有价格时 cost 为 null 并注明 costMissing', () => {
  assert.deepEqual(check(patch('usage.recorded', { cost: null, costMissing: 'no_price', purpose: 'test' }, ['agentId'])), []);
  assert.deepEqual(check(patch('usage.recorded', { costMissing: 'free' })), ['data.costMissing']);
});

test('[I-02] provider.default_model_set 可以清除（null）；provider.configured 的自定义接口与测试写法', () => {
  assert.deepEqual(check(patch('provider.default_model_set', { modelRef: null })), []);
  assert.deepEqual(check(patch('provider.configured', {
    origin: 'custom', brand: 'other', defaultAvatar: null, wireFormat: 'test.scripted', baseUrl: 'scripted://local', auth: { scheme: 'none' },
    compat: {}, models: [],
  }, ['timeouts', 'retry'])), []);
  assert.deepEqual(check(patch('provider.configured', { compat: { parallelToolCalls: true } })), ['data.compat.parallelToolCalls']);
});

test('[I-02] 写法标识：WireFormat 三个值、test.scripted、ext.<插件写法>', () => {
  for (const value of ['openai_chat', 'openai_responses', 'anthropic_messages', 'test.scripted', 'ext.com.acme.wire']) {
    assert.equal(protocolId.check(value).ok, true, value);
  }
  for (const value of ['grpc', 'ext.', 'test.other', '']) assert.equal(protocolId.check(value).ok, false, value);
});

test('[I-17] 密钥位：四种写法合格，别的写法都不收', () => {
  for (const value of ['provider:deepseek', `mcp:${MCP}`, 'ext.com.acme.tool/webhook', `gateway.device.${DEV}`]) {
    assert.equal(secretSlot.check(value).ok, true, value);
  }
  for (const value of ['provider:', 'provider:DeepSeek', 'mcp:mcp_1', 'ext.com.acme.tool', 'ext.com.acme.tool/', 'gateway.device.dev_1', 'openai']) {
    assert.equal(secretSlot.check(value).ok, false, value);
  }
});

test('[I-17] secret.set、secret.removed、secret.leak_blocked 的数据里没有放值的地方', () => {
  assert.deepEqual(check(patch('secret.set', { value: 'x'.repeat(24) })), ['data.value']);
  assert.deepEqual(check(patch('secret.removed', { value: 'x'.repeat(24) })), ['data.value']);
  assert.deepEqual(check(patch('secret.leak_blocked', { value: 'x'.repeat(24) })), ['data.value']);
  assert.deepEqual(check(patch('secret.leak_blocked', { outlet: 'user_text', producer: 'gateway' }, ['slot', 'eventType', 'fieldPath'])), []);
  assert.deepEqual(check(patch('secret.leak_blocked', { count: 0 })), ['data.count']);
});

// Description of overall comparison: not read alone spec.modelText (check:modeltext It's a model text reading.
test('[I-22] model.output_delta：text 是模型文字；不等落盘', () => {
  assert.deepEqual(coreEventCatalog.get('model.output_delta'), {
    type: 'model.output_delta', v: 1, owner: '03', producers: ['models'], provenance: ['observed'], scope: [], corr: 'required',
    payload: modelOutputDeltaData, modelText: ['text'], blobs: 'optional', durable: false,
  });
  assert.deepEqual(check(patch('model.output_delta', { text: '好的' })), ['data.text']);
  assert.deepEqual(check(patch('model.output_delta', { offset: 1.5 })), ['data.offset']);
});

test('[I-02] provider.connection_tested：observed 是模型写的文字，三项各一处', () => {
  assert.deepEqual(coreEventCatalog.get('provider.connection_tested'), {
    type: 'provider.connection_tested', v: 1, owner: '03', producers: ['models'], provenance: ['observed'], scope: [], corr: 'optional',
    payload: providerConnectionTestedData, modelText: ['results.images.observed', 'results.stream.observed', 'results.tools.observed'],
    blobs: 'optional', durable: true,
  });
  const tools = { outcome: 'skipped', callIds: [] };
  assert.deepEqual(check(patch('provider.connection_tested', { results: { ...SAMPLES['provider.connection_tested'].results, tools } })), []);
  assert.deepEqual(check(patch('provider.connection_tested', { results: { ...SAMPLES['provider.connection_tested'].results, tools: { ...tools, outcome: 'ok' } } })), ['data.results.tools.outcome']);
});
