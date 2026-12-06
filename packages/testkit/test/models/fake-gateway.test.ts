import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RedactStream, SecretRedactor } from '@product/contracts';
import { coreEventCatalog } from '@product/protocol';
import { FakeClock } from '../../src/core/fake-clock.js';
import { MemoryJournal } from '../../src/core/memory-journal.js';
import { SeededIds } from '../../src/core/seeded.js';
import { FakeModelGateway } from '../../src/models/fake-gateway.js';
import { modelGatewayContract } from '../../src/models/gateway-contract.js';
import type { ModelScript } from '../../src/models/scripted.js';

function journalFor(clock: FakeClock, ids: SeededIds): MemoryJournal {
  return new MemoryJournal({
    clock, ids, catalog: coreEventCatalog, source: { plugin: 'test.fake-model', version: '0.1.0' }, modules: { 'test.fake-model': 'models' },
    projection: { projectionVersion: 'test', initial: () => ({}), apply: (state) => state },
  });
}

modelGatewayContract(async (env) => ({
  impl: async (script, { redactor }) => {
    const journal = journalFor(env.clock, env.ids);
    const gateway = new FakeModelGateway({ journal, clock: env.clock, ids: env.ids, script, redactor });
    return { gateway, journal, ref: (modelId) => gateway.ref(modelId) };
  },
  close: async () => undefined,
}), { label: 'FakeModelGateway' });

test('03 14：替身的 models() 列出脚本里的模型；标了缺密钥的不就绪，调用在准备阶段失败；设置一面照写事件', async () => {
  const clock = new FakeClock(0);
  const ids = new SeededIds({ seed: 3, clock });
  const journal = journalFor(clock, ids);
  const script: ModelScript = { format: 1, name: 'f', clock: { startAt: 0 }, ids: { seed: 3 }, models: {
    a: { caps: { contextWindow: 8_000, maxOutput: 1_000, tools: false, images: false }, turns: [{ id: 't', reply: { text: 'ok' } }] },
    b: { caps: { contextWindow: 8_000, maxOutput: 1_000, tools: false, images: true }, turns: [] },
  } };
  const gateway = new FakeModelGateway({ journal, clock, ids, script, missingCredentials: ['b'] });
  assert.deepEqual(gateway.models().map((m) => [m.ref.modelId, m.ready]), [['a', true], ['b', false]]);
  assert.deepEqual(gateway.models().map((m) => m.images), [false, true]);
  const manifest = await journal.blobs.put(new TextEncoder().encode('{}'), 'application/json');
  const out = await gateway.call({
    model: gateway.ref('b'), messages: [], meta: { purpose: 'step', scope: {}, actor: { kind: 'user' }, manifest, includes: { instructions: [], messages: [], reports: [], notices: [] } },
  }, { signal: new AbortController().signal });
  assert.equal(out.ok ? null : out.failure.kind, 'missing_credentials');
  await gateway.setDefaultModel(gateway.ref('a'), { kind: 'user' });
  const types: string[] = [];
  for await (const e of journal.read({ afterSeq: 0 })) types.push(e.type);
  assert.deepEqual(types, ['provider.default_model_set']);
});

test('03 12：替身取消预算沿用设过的币种；没设过、已取消的再取消都不写', async () => {
  const clock = new FakeClock(0);
  const ids = new SeededIds({ seed: 3, clock });
  const journal = journalFor(clock, ids);
  const script: ModelScript = { format: 1, name: 'b', clock: { startAt: 0 }, ids: { seed: 3 }, models: {} };
  const gateway = new FakeModelGateway({ journal, clock, ids, script });
  const root = 'tsk_01JX0000000000000000000000';
  await gateway.setBudget(root, null, { kind: 'user' });
  await gateway.setBudget(root, { limitMicros: 1_000_000, currency: 'USD' }, { kind: 'user' });
  await gateway.setBudget(root, null, { kind: 'user' });
  await gateway.setBudget(root, null, { kind: 'user' });
  const data: unknown[] = [];
  for await (const e of journal.read({ afterSeq: 0 })) data.push(e.data);
  assert.deepEqual(data, [
    { rootTaskId: root, limitMicros: 1_000_000, currency: 'USD', warnPermille: 800, fxRates: {}, cleared: false },
    { rootTaskId: root, limitMicros: 0, currency: 'USD', warnPermille: 800, fxRates: {}, cleared: true },
  ]);
});

/** Fluid de-sensitization leaves the whole section.flush"to reproduce."textLength It's written, the clips are 0."*/
function holdUntilFlush(): SecretRedactor {
  const stream = (): RedactStream => {
    let pending = '';
    return {
      push: (chunk) => {
        pending += chunk;
        return '';
      },
      flush: () => {
        const out = pending;
        pending = '';
        return out;
      },
      hits: [],
    };
  };
  return {
    version: 'hold', check: () => [], redact: (text) => ({ value: text, hits: [] }), redactJson: (value) => ({ value, hits: [] }), stream,
  };
}

/** Only add text Length of embedded strings in the channel, without comparing or spelling the model text.*/
function textChannelLength(data: unknown): number {
  if (typeof data !== 'object' || data === null || !('channel' in data) || data.channel !== 'text' || !('text' in data)) return 0;
  return stringLeaves(data.text);
}

function stringLeaves(value: unknown): number {
  if (typeof value === 'string') return value.length;
  if (Array.isArray(value)) return value.reduce((sum, item) => sum + stringLeaves(item), 0);
  if (typeof value !== 'object' || value === null) return 0;
  return Object.values(value).reduce((sum, item) => sum + stringLeaves(item), 0);
}

function numberField(data: unknown, key: string): number {
  if (typeof data !== 'object' || data === null || !(key in data)) return -1;
  const value = Object.getOwnPropertyDescriptor(data, key)?.value;
  return typeof value === 'number' ? value : -1;
}

test('I-22：脱敏流留到 flush 的文字写成 text 片段，长度合计等于 textLength', async () => {
  const clock = new FakeClock(0);
  const ids = new SeededIds({ seed: 3, clock });
  const journal = journalFor(clock, ids);
  const reply = '三行待办已经写好';
  const script: ModelScript = {
    format: 1, name: 'flush', clock: { startAt: 0 }, ids: { seed: 3 },
    models: {
      a: {
        caps: { contextWindow: 8_000, maxOutput: 1_000, tools: false, images: false },
        turns: [{ id: 't', reply: { text: reply, pace: { firstByteMs: 0, gapMs: 0, chunkChars: 4 } } }],
      },
    },
  };
  const gateway = new FakeModelGateway({ journal, clock, ids, script, redactor: holdUntilFlush() });
  const manifest = await journal.blobs.put(new TextEncoder().encode('{}'), 'application/json');
  const out = await gateway.call({
    model: gateway.ref('a'), messages: [],
    meta: { purpose: 'step', scope: {}, actor: { kind: 'user' }, manifest, includes: { instructions: [], messages: [], reports: [], notices: [] } },
  }, { signal: new AbortController().signal });
  assert.ok(out.ok, out.ok ? '' : out.failure.message);
  const events = [];
  for await (const event of journal.read({ afterSeq: 0 })) events.push(event);
  const finished = events.find((event) => event.type === 'model.call_finished');
  assert.ok(finished !== undefined);
  const textLength = numberField(finished.data, 'textLength');
  const total = events.reduce((sum, event) => sum + (event.type === 'model.output_delta' ? textChannelLength(event.data) : 0), 0);
  assert.equal(textLength, reply.length);
  assert.equal(total, textLength);
});

test('Z-485 第 5 条：替身的连接测试收到已中止的信号时什么都不写，返回 { cancelled: true }；不带信号的照写报告', async () => {
  const clock = new FakeClock(0);
  const ids = new SeededIds({ seed: 3, clock });
  const journal = journalFor(clock, ids);
  const script: ModelScript = { format: 1, name: 'c', clock: { startAt: 0 }, ids: { seed: 3 }, models: {} };
  const gateway = new FakeModelGateway({ journal, clock, ids, script });
  const stopped = new AbortController();
  stopped.abort('service_stopping');
  assert.deepEqual(await gateway.testConnection(gateway.ref('a'), { kind: 'user' }, { signal: stopped.signal }), { cancelled: true });
  await gateway.testConnection(gateway.ref('a'), { kind: 'user' });
  const types: string[] = [];
  for await (const e of journal.read({ afterSeq: 0 })) types.push(e.type);
  assert.deepEqual(types, ['provider.connection_tested']);
});
