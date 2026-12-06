import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Contributed, ModelProvider, ModelRequest, SecretRedactor, SecretStore } from '@product/contracts';
import { coreEventCatalog, type ActorRef, type EventEnvelope, type ProviderConfig, type SecretSlot } from '@product/protocol';
import { FakeClock, MemoryJournal, ScriptedModel, SeededIds, SeededRandom, scriptedConfig, type ModelScript } from '@product/testkit';
import { ConfigRejected, createModels, type ModelService } from '../src/admin.js';
import { loadBundledCatalog } from '../src/catalog.js';
import { SCRIPTED_URL } from '../src/config.js';
import { testRedactor } from './helpers.js';

const USER: ActorRef = { kind: 'user' };
const START = 1_767_225_600_000;

function fakeSecrets(journal: MemoryJournal, slots: Set<string>, usable = { value: true }): SecretStore & SecretRedactor {
  return {
    ...testRedactor(),
    set: async (slot: SecretSlot) => {
      slots.add(slot);
      await journal.appendAs({ plugin: 'builtin.secrets', version: '0.1.0' }, [{ type: 'secret.set', provenance: 'observed', actor: USER, scope: {}, data: { slot, fingerprint: '0123abcd', setAt: START } }]);
      return { fingerprint: '0123abcd' };
    },
    remove: async () => undefined,
    status: async (prefix) => [...slots].filter((s) => prefix === undefined || s.startsWith(prefix)).map((slot) => ({ slot: slot as SecretSlot, setAt: START, fingerprint: '0123abcd' })),
    use: async () => ({ missing: true as const }),
    findByDigest: async () => null,
    readPluginSecret: async () => null,
    scanner: () => ({ find: () => [] }),
    health: () => ({ usable: usable.value, masterKeySource: 'local_file', protectedByOs: false }),
  };
}

interface Rig { journal: MemoryJournal; clock: FakeClock; models: ModelService; secrets: SecretStore & SecretRedactor; model: ScriptedModel; streams: { n: number }; script: ModelScript; usable: { value: boolean } }

async function rig(over: Partial<ModelScript['models']> = {}): Promise<Rig> {
  const clock = new FakeClock(START);
  const ids = new SeededIds({ seed: 2, clock });
  const journal = new MemoryJournal({
    clock, ids, catalog: coreEventCatalog, source: { plugin: 'builtin.models', version: '0.1.0' },
    projection: { projectionVersion: 'test', initial: () => ({}), apply: (state) => state },
  });
  const script: ModelScript = {
    format: 1, name: 'g', clock: { startAt: START }, ids: { seed: 2 },
    models: { m: { caps: { contextWindow: 64_000, maxOutput: 4_000, tools: true, images: false }, turns: [{ id: 't1', reply: { text: 'OK', usage: { input: 5, output: 1 } } }], onExhausted: 'repeat_last' }, ...over },
  };
  const model = new ScriptedModel(script);
  const streams = { n: 0 };
  const counted: ModelProvider = { wireFormat: model.wireFormat, displayName: model.displayName, stream: (r, t, c) => { streams.n += 1; return model.stream(r, t, c); } };
  const contributed: Contributed<ModelProvider> = { plugin: 'test.scripted', id: 'scripted', title: '脚本化假模型', trust: 'builtin', meta: null, impl: counted };
  const usable = { value: true };
  const secrets = fakeSecrets(journal, new Set(), usable);
  const { service } = await createModels({
    journal, clock, ids, random: new SeededRandom(4), secrets, providers: () => [contributed], priceSources: () => [],
    catalog: { catalogVersion: 't', checkedAt: 't', providers: [] }, allowScripted: true,
  });
  return { journal, clock, models: service, secrets, model, streams, script, usable };
}

async function all(journal: MemoryJournal): Promise<EventEnvelope[]> {
  const out: EventEnvelope[] = [];
  for await (const e of journal.read({ afterSeq: 0 })) out.push(e);
  return out;
}

async function request(journal: MemoryJournal, model = 'm', over: Partial<ModelRequest> = {}): Promise<ModelRequest> {
  const manifest = await journal.blobs.put(new TextEncoder().encode('{}'), 'application/json');
  return {
    model: { providerId: 'scripted', modelId: model }, messages: [{ role: 'user', content: [{ type: 'text', text: '你好' }] }],
    meta: { purpose: 'step', scope: {}, actor: USER, manifest, includes: { instructions: [], messages: [], reports: [], notices: [] } }, ...over,
  };
}

async function drive<T>(clock: FakeClock, p: Promise<T>): Promise<T> {
  let settled = false;
  void Promise.allSettled([p]).then(() => { settled = true; }); // It's only for the back-scraping cycle, the result and the error.return p Hand it over.
  for (let i = 0; i < 2_000 && !settled; i += 1) await clock.advance(50);
  return p;
}

test('03 8.3、7.2：保存时校验地址、上下文长度、重复标识、附加头；测试用配置只在开发入口可用', async () => {
  const r = await rig();
  const base = scriptedConfig(r.script);
  const bad: ProviderConfig = {
    ...base, wireFormat: 'openai_chat', baseUrl: 'ftp://x', compat: { extraHeaders: { Authorization: 'x' }, extraBody: { model: 'y' } },
    models: [{ modelId: 'a', displayName: 'a', enabled: true, caps: {} }, { modelId: 'b', displayName: 'b', aliases: ['a'], enabled: false, caps: {} }],
  };
  const out = await r.models.saveProvider(bad, USER);
  assert.ok(!out.ok);
  assert.deepEqual(out.errors.map((e) => e.code).sort(), ['capacity_required', 'duplicate_id', 'invalid_compat', 'invalid_compat', 'invalid_url']);
  const { service: release } = await createModels({ ...r.models.deps, allowScripted: false });
  const rejected = await release.saveProvider(base, USER);
  assert.deepEqual(rejected.ok ? [] : rejected.errors.map((e) => e.code), ['invalid_url']);
  assert.equal((await all(r.journal)).length, 0);
});

test('03 3.1：改动类方法只接受桌面会话；手机和 Agent 调用直接拒绝', async () => {
  const r = await rig();
  await assert.rejects(r.models.saveProvider(scriptedConfig(r.script), { kind: 'user', deviceId: 'dev_01JX0000000000000000000000' }), /桌面会话/);
  await assert.rejects(r.models.setDefaultModel(null, { kind: 'agent', agentId: 'agt_01JX0000000000000000000000' }), /桌面会话/);
});

test('03 3.1、5.1：保存测试用配置后 models() 可用，call 经脚本化假模型完成并写齐事件；能力逐项标来源', async () => {
  const r = await rig();
  const saved = await r.models.saveProvider(scriptedConfig(r.script), USER);
  assert.ok(saved.ok && /^[0-9a-f]{64}$/.test(saved.configHash));
  assert.deepEqual(r.models.models().map((m) => [m.ref.modelId, m.ready, m.problems]), [['m', true, []]]);
  assert.deepEqual(r.models.models().map((m) => m.images), [false]);
  const caps = r.models.capabilities({ providerId: 'scripted', modelId: 'm' });
  assert.equal(caps?.contextWindow, 64_000);
  assert.equal(caps?.sources.contextWindow, 'catalog');
  assert.equal(r.models.capabilities({ providerId: 'scripted', modelId: 'nope' }), null);
  const out = await drive(r.clock, r.models.call(await request(r.journal), { signal: new AbortController().signal }));
  assert.ok(out.ok, out.ok ? '' : out.failure.message);
  const ts = (await all(r.journal)).map((e) => e.type);
  assert.deepEqual([ts[0], ts[1], ts.at(-2), ts.at(-1)], ['provider.configured', 'model.call_started', 'model.call_finished', 'usage.recorded']);
  assert.ok(r.models.estimateInputTokens(await request(r.journal)) > 0);
});

test('03 3.1、7.2（Z-379）：models() 每项的 images 取合成后的 input.images；哪层都没写是 null，你改的层优先', async () => {
  const r = await rig();
  const cfg = scriptedConfig(r.script);
  const model = cfg.models[0];
  assert.ok(model !== undefined);
  const unknown = { ...model, caps: { catalog: { contextWindow: 64_000 } } };
  assert.ok((await r.models.saveProvider({ ...cfg, models: [unknown] }, USER)).ok);
  assert.deepEqual(r.models.models().map((m) => m.images), [null]);
  assert.ok((await r.models.saveProvider({ ...cfg, models: [{ ...unknown, caps: { ...unknown.caps, user: { input: { images: true } } } }] }, USER)).ok);
  assert.deepEqual(r.models.models().map((m) => m.images), [true]);
});

test('03 6.1、14：要密钥而没设时以 missing_credentials 失败，不联网、不写事件；设好密钥后就绪；密钥库打不开标 key_store_locked', async () => {
  const r = await rig();
  const cfg: ProviderConfig = { ...scriptedConfig(r.script), auth: { scheme: 'api_key', secretSlot: 'provider:scripted' } };
  assert.ok((await r.models.saveProvider(cfg, USER)).ok);
  assert.deepEqual(r.models.models()[0]?.problems, ['no_credentials']);
  const before = (await all(r.journal)).length;
  const out = await r.models.call(await request(r.journal), { signal: new AbortController().signal });
  assert.deepEqual(out.ok ? null : [out.failure.kind, out.failure.stage, out.failure.attempts], ['missing_credentials', 'prepare', 0]);
  assert.equal(r.streams.n, 0);
  assert.equal((await all(r.journal)).length, before);
  await r.secrets.set('provider:scripted', 'x', USER);
  await r.clock.advance(0);
  assert.equal(r.models.models()[0]?.ready, true);
  r.usable.value = false;
  assert.deepEqual(r.models.models()[0]?.problems, ['key_store_locked']);
  const locked = await r.models.call(await request(r.journal), { signal: new AbortController().signal });
  assert.equal(locked.ok ? null : locked.failure.message, '密钥库无法解锁，请重新输入密钥');
});

test('03 6.1：未知模型 not_found、停用的模型 config_incomplete、设了插件额度而没有价格 quota，都在准备阶段', async () => {
  const r = await rig();
  const cfg = scriptedConfig(r.script);
  await r.models.saveProvider({ ...cfg, models: cfg.models.map((m) => ({ ...m, enabled: false })) }, USER);
  const kinds = [];
  for (const req of [await request(r.journal, 'nope'), await request(r.journal)]) {
    const out = await r.models.call(req, { signal: new AbortController().signal });
    kinds.push(out.ok ? 'ok' : out.failure.kind);
  }
  await r.models.saveProvider(cfg, USER);
  const limited = await request(r.journal);
  const out = await r.models.call({ ...limited, meta: { ...limited.meta, pluginLimit: { dailyLimitMicros: 1, dailyLimitCurrency: 'USD' } } }, { signal: new AbortController().signal });
  kinds.push(out.ok ? 'ok' : out.failure.kind);
  assert.deepEqual(kinds, ['not_found', 'config_incomplete', 'quota']);
  assert.equal(r.streams.n, 0);
});

test('03 8.7：默认模型只能指向已启用、有上下文长度的模型；相同不写；停用或删除时同一批清空', async () => {
  const r = await rig();
  const cfg = scriptedConfig(r.script);
  await r.models.saveProvider(cfg, USER);
  await assert.rejects(r.models.setDefaultModel({ providerId: 'scripted', modelId: 'nope' }, USER), (e: unknown) => e instanceof ConfigRejected && e.errors[0]?.code === 'invalid_id');
  await r.models.setDefaultModel({ providerId: 'scripted', modelId: 'm' }, USER);
  await r.models.setDefaultModel({ providerId: 'scripted', modelId: 'm' }, USER);
  await r.models.saveProvider({ ...cfg, enabled: false }, USER);
  await r.models.saveProvider(cfg, USER);
  await r.models.setDefaultModel({ providerId: 'scripted', modelId: 'm' }, USER);
  await r.models.removeProvider('scripted', USER);
  await r.models.removeProvider('scripted', USER);
  const events = await all(r.journal);
  assert.deepEqual(events.map((e) => [e.type, e.type === 'provider.default_model_set' ? JSON.stringify(e.data) : '']), [
    ['provider.configured', ''], ['provider.default_model_set', '{"modelRef":{"providerId":"scripted","modelId":"m"}}'],
    ['provider.configured', ''], ['provider.default_model_set', '{"modelRef":null}'], ['provider.configured', ''],
    ['provider.default_model_set', '{"modelRef":{"providerId":"scripted","modelId":"m"}}'], ['provider.removed', ''], ['provider.default_model_set', '{"modelRef":null}'],
  ]);
  assert.deepEqual(r.models.models(), []);
});

test('03 8.7：用别名设默认模型，记下的是模型本名，models() 里找得到它', async () => {
  const r = await rig();
  const cfg = scriptedConfig(r.script);
  await r.models.saveProvider({ ...cfg, models: cfg.models.map((m) => ({ ...m, aliases: ['m-latest'] })) }, USER);
  await r.models.setDefaultModel({ providerId: 'scripted', modelId: 'm-latest' }, USER);
  const set = (await all(r.journal)).filter((e) => e.type === 'provider.default_model_set').map((e) => JSON.stringify(e.data));
  assert.deepEqual(set, ['{"modelRef":{"providerId":"scripted","modelId":"m"}}']);
  assert.deepEqual(r.models.models().map((m) => m.ref.modelId), ['m']);
});

test('03 6.1：配置的写法没装（没有对应的 model_provider）时 models() 标 wire_missing、不就绪，调用以 config_incomplete 失败', async () => {
  const r = await rig();
  const cfg = scriptedConfig(r.script);
  assert.ok((await r.models.saveProvider({ ...cfg, wireFormat: 'openai_chat', baseUrl: 'http://127.0.0.1:9' }, USER)).ok);
  assert.deepEqual(r.models.models().map((m) => [m.ready, m.problems]), [[false, ['wire_missing']]]);
  const out = await r.models.call(await request(r.journal), { signal: new AbortController().signal });
  assert.deepEqual(out.ok ? null : [out.failure.kind, out.failure.stage], ['config_incomplete', 'prepare']);
});

test('Z-456：catalogProviders 列出内置目录的服务商和现成的配置模板（原样交给 saveProvider）、模型名和能不能看图，标出配过没有', async () => {
  const r = await rig();
  const { service } = await createModels({ ...r.models.deps, catalog: loadBundledCatalog() });
  const [deepseek, ...rest] = await service.catalogProviders();
  assert.equal(rest.length, 0);
  assert.ok(deepseek !== undefined);
  assert.deepEqual(
    [deepseek.providerId, deepseek.displayName, deepseek.secretSlot, deepseek.keyHelpUrl, deepseek.wireFormats, deepseek.template.wireFormat, deepseek.template.baseUrl, deepseek.configured],
    ['deepseek', 'DeepSeek', 'provider:deepseek', 'https://platform.deepseek.com/api_keys', ['anthropic_messages', 'openai_chat'], 'anthropic_messages', 'https://api.deepseek.com/anthropic', false],
  );
  assert.deepEqual(deepseek.models, [
    { modelId: 'deepseek-flash', displayName: 'DeepSeek Flash', images: true },
    { modelId: 'deepseek-v4-pro', displayName: 'DeepSeek V4 Pro', images: false },
  ]);
  assert.deepEqual(deepseek.template.auth, { scheme: 'api_key', secretSlot: 'provider:deepseek' });
  assert.ok((await service.saveProvider(deepseek.template, USER)).ok);
  assert.deepEqual((await service.catalogProviders()).map((p) => p.configured), [true]);
});

test('03 10、7.2：连接测试的流式一项写 provider.connection_tested，成为实测层；配置摘要变了就失效', async () => {
  const r = await rig();
  const cfg = scriptedConfig(r.script);
  await r.models.saveProvider({ ...cfg, models: cfg.models.map((m) => ({ ...m, caps: { catalog: { ...m.caps.catalog, streamUsage: null } } })) }, USER);
  const report = await drive(r.clock, r.models.testConnection({ providerId: 'scripted', modelId: 'm' }, USER));
  // Scripts only return.OK: Tool without structured call fail;script models images Yes false, see one before sending out capability_missing Failure.
  assert.deepEqual([report.results.stream.outcome, report.results.tools.outcome, report.results.images.outcome], ['pass', 'fail', 'error']);
  assert.equal(report.results.images.failure, 'capability_missing');
  assert.equal(r.models.capabilities({ providerId: 'scripted', modelId: 'm' })?.sources.streamUsage, 'tested');
  await r.models.saveProvider({ ...cfg, baseUrl: SCRIPTED_URL, compat: { recordRaw: true } }, USER);
  assert.notEqual(r.models.capabilities({ providerId: 'scripted', modelId: 'm' })?.sources.streamUsage, 'tested');
  const types = (await all(r.journal)).map((e) => e.type);
  assert.ok(types.includes('provider.connection_tested') && types.includes('usage.recorded'));
});

test('03 10.1：连接测试每项不重试，第一次连不上就记 error（平时的调用会重试）', async () => {
  const r = await rig({ m: { caps: { contextWindow: 64_000, maxOutput: 4_000, tools: true, images: false }, turns: [{ id: 't1', attempts: [{ connect: 'refuse' }, { stream: [{ text: 'OK' }] }] }], onExhausted: 'repeat_last' } });
  await r.models.saveProvider(scriptedConfig(r.script), USER);
  const report = await drive(r.clock, r.models.testConnection({ providerId: 'scripted', modelId: 'm' }, USER));
  assert.deepEqual([report.results.stream.outcome, report.results.stream.failure], ['error', 'network']);
});

test('03 11.4、12：手填价格写 usage.price_table_updated 并存价格表；预算写 usage.budget_set，取消时 cleared', async () => {
  const r = await rig();
  await r.models.setManualPrices([{ model: { providerId: 'scripted', modelId: 'm' }, currency: 'USD', perMTok: { input: 1_000_000, output: 2_000_000 }, source: { kind: 'manual', sourceId: 'manual', version: '1' } }], USER);
  assert.deepEqual(await r.models.updatePrices('models_dev', USER), { error: '没有价格来源 models_dev' });
  await r.models.setBudget('tsk_01JX0000000000000000000000', { limitMicros: 5_000_000, currency: 'USD' }, USER);
  await r.models.setBudget('tsk_01JX0000000000000000000000', null, USER);
  const events = await all(r.journal);
  assert.deepEqual(events.map((e) => e.type), ['usage.price_table_updated', 'usage.budget_set', 'usage.budget_set']);
  const [prices, set, cleared] = events;
  assert.equal(prices?.blobs?.length, 1);
  assert.deepEqual([set?.data, cleared?.data], [
    { rootTaskId: 'tsk_01JX0000000000000000000000', limitMicros: 5_000_000, currency: 'USD', warnPermille: 800, fxRates: {}, cleared: false },
    { rootTaskId: 'tsk_01JX0000000000000000000000', limitMicros: 0, currency: 'USD', warnPermille: 800, fxRates: {}, cleared: true },
  ]);
});

test('03 3.1、12（Z-362）：本来没有预算时取消什么都不写；手机设一个数照写，手机取消（不设上限）拒绝且不写事件', async () => {
  const r = await rig();
  const root = 'tsk_01JX0000000000000000000001';
  const phone: ActorRef = { kind: 'user', deviceId: 'dev_01JX0000000000000000000000' };
  await r.models.setBudget(root, null, USER);
  assert.deepEqual(await all(r.journal), []);
  await r.models.setBudget(root, { limitMicros: 2_000_000, currency: 'CNY', warnPermille: 500 }, phone);
  await assert.rejects(r.models.setBudget(root, null, phone), /桌面会话/);
  const events = await all(r.journal);
  assert.deepEqual(events.map((e) => [e.type, e.actor]), [['usage.budget_set', phone]]);
  await r.models.setBudget(root, null, USER);
  assert.deepEqual((await all(r.journal)).at(-1)?.data, { rootTaskId: root, limitMicros: 0, currency: 'CNY', warnPermille: 500, fxRates: {}, cleared: true });
  await r.models.setBudget(root, null, USER);
  assert.equal((await all(r.journal)).length, 2);
});
