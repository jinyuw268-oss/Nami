import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Contributed, ModelProvider, SecretRedactor, SecretStore } from '@product/contracts';
import { coreEventCatalog, type EventEnvelope, type ModelCapabilities, type ProtocolId, type ProviderConfig } from '@product/protocol';
import { FakeClock, MemoryJournal, SeededIds, SeededRandom, loadCapture, startFixtureServer, type CaptureResponse, type FixtureServer } from '@product/testkit';
import { anthropicMessages } from '../src/adapters/anthropic.js';
import { openaiChat } from '../src/adapters/openai-chat.js';
import { createModels, type ModelService } from '../src/admin.js';
import { createHttpTransport } from '../src/http.js';
import { modelWiresPlugin } from '../src/plugin.js';
import { CAPTURES, SECRET, testRedactor, testRequest } from './helpers.js';

const START = 1_767_225_600_000;
const SLOT = 'provider:acme';

function secrets(): SecretStore & SecretRedactor {
  return {
    ...testRedactor(), set: async () => ({ fingerprint: '0123abcd' }), remove: async () => undefined,
    status: async () => [{ slot: SLOT, setAt: START, fingerprint: '0123abcd' }],
    use: async <T>(slot: string, fn: (value: string) => Promise<T>): Promise<T | { missing: true }> => (slot === SLOT ? fn(SECRET) : { missing: true }),
    findByDigest: async () => null, readPluginSecret: async () => null, scanner: () => ({ find: () => [] }),
    health: () => ({ usable: true, masterKeySource: 'local_file', protectedByOs: false }),
  };
}

const wires: Contributed<ModelProvider>[] = [anthropicMessages, openaiChat].map((impl) => ({ plugin: 'builtin.model-wires', id: impl.wireFormat, title: impl.displayName, trust: 'builtin', meta: null, impl }));

interface Loopback { server: FixtureServer; journal: MemoryJournal; service: ModelService }

async function loopback(
  wireFormat: ProtocolId, path: string, responses: CaptureResponse[], caps: Partial<ModelCapabilities> = {}, compat: ProviderConfig['compat'] = {},
): Promise<Loopback> {
  const server = await startFixtureServer({ responses, clock: { now: () => 0, sleep: async () => {} } });
  const clock = new FakeClock(START);
  const ids = new SeededIds({ seed: 3, clock });
  const journal = new MemoryJournal({
    clock, ids, catalog: coreEventCatalog, source: { plugin: 'builtin.models', version: '0.1.0' },
    projection: { projectionVersion: 'test', initial: () => ({}), apply: (state) => state },
  });
  const store = secrets();
  const { service } = await createModels({
    journal, clock, ids, random: new SeededRandom(3), secrets: store, providers: () => wires, priceSources: () => [],
    catalog: { catalogVersion: 't', checkedAt: 't', providers: [] }, allowScripted: false,
    http: createHttpTransport({ secrets: store, blobs: journal.blobs }),
  });
  const cfg: ProviderConfig = {
    providerId: 'acme', displayName: 'Acme', kind: 'cloud', enabled: true, origin: 'custom', brand: 'acme', defaultAvatar: null,
    wireFormat, baseUrl: server.url + path, auth: { scheme: 'api_key', secretSlot: SLOT }, compat,
    models: [{ modelId: 'deepseek-flash', displayName: 'Flash', enabled: true, caps: { user: { contextWindow: 64_000, maxOutputTokens: 4_000, ...caps } } }],
  };
  const saved = await service.saveProvider(cfg, { kind: 'user' });
  assert.ok(saved.ok, JSON.stringify(saved));
  return { server, journal, service };
}

async function callThrough(wireFormat: ProtocolId, fixture: string, path: string): Promise<{ events: EventEnvelope[]; ok: boolean; requestPath?: string; keyHeader?: string }> {
  const { server, journal, service } = await loopback(wireFormat, path, [await loadCapture(CAPTURES, fixture)]);
  try {
    const manifest = await journal.blobs.put(new TextEncoder().encode('{}'), 'application/json');
    const base = testRequest();
    const out = await service.call({ ...base, model: { providerId: 'acme', modelId: 'deepseek-flash' }, meta: { ...base.meta, manifest } }, { signal: new AbortController().signal });
    const events: EventEnvelope[] = [];
    for await (const e of journal.read({ afterSeq: 0 })) events.push(e);
    const r = server.requests[0];
    return {
      events, ok: out.ok,
      ...(r === undefined ? {} : { requestPath: r.path, keyHeader: r.headers['x-api-key'] ?? r.headers['authorization'] ?? '' }),
    };
  } finally {
    await server.close();
  }
}

test('P1-22 两种写法从模型接入走到回环的夹具服务器：调用完成，写齐 call_finished 与 usage.recorded，密钥只在请求头里', async () => {
  for (const [wire, fixture, path, expectPath, key] of [
    ['anthropic_messages', 'handwritten-anthropic_messages-text', '/anthropic', '/anthropic/v1/messages', SECRET],
    ['openai_chat', 'handwritten-openai_chat-text', '', '/chat/completions', `Bearer ${SECRET}`],
  ] as const) {
    const r = await callThrough(wire, fixture, path);
    assert.equal(r.ok, true, wire);
    assert.equal(r.requestPath, expectPath);
    assert.equal(r.keyHeader, key);
    const types = r.events.map((e) => e.type);
    assert.ok(types.includes('model.call_finished') && types.includes('usage.recorded'), `${wire}: ${types.join(',')}`);
    assert.equal(JSON.stringify(r.events).includes(SECRET), false);
  }
});

/** Rewrite toolnames, parameters and answers with readily available kits to extract the response required for the connection test; change only the contents and block writings remain unchanged.*/
async function rewritten(fixture: string, pairs: readonly (readonly [string, string])[]): Promise<CaptureResponse> {
  const c = await loadCapture(CAPTURES, fixture);
  const edit = (s: string): string => pairs.reduce((acc, [from, to]) => acc.replaceAll(from, to), s);
  return { ...c, chunks: c.chunks.map((k) => ({ t: k.t, bytes: new TextEncoder().encode(edit(new TextDecoder().decode(k.bytes))) })) };
}

const TOOL_EDIT = [['fs_read', 'record_color'], ['{\\"path\\": \\"notes.txt\\"}', '{\\"color\\": \\"Blue\\"}']] as const;

test('P1-22、03 第 10.1 节：连接测试三项经两种写法走到回环夹具服务器都通过；第二次工具调用带回推理和“已记录”，看图一项发出 PNG', async () => {
  for (const [wire, path, prefix, replayMark, imageMark] of [
    ['anthropic_messages', '/anthropic', 'handwritten-anthropic_messages', '"signature":"sig-hw-a5-0001"', '"media_type":"image/png"'],
    ['openai_chat', '', 'handwritten-openai_chat', '"reasoning_content":"用户想看 notes.txt 的内容，我需要先读这个文件。"', '"url":"data:image/png;base64,'],
  ] as const) {
    const responses = [
      await loadCapture(CAPTURES, `${prefix}-text`), await rewritten(`${prefix}-reasoning-tool-call`, TOOL_EDIT),
      await loadCapture(CAPTURES, `${prefix}-text`), await rewritten(`${prefix}-text`, [['你好！', 'Red']]),
    ];
    const caps: Partial<ModelCapabilities> = { input: { images: true }, reasoning: { supported: true, canTurnOff: true, efforts: [], streams: 'full', replay: 'all_turns' } };
    // Chat Write a picture.DeepSeek Directory interfaces are brought back by default reasoning_content.
    const { server, journal, service } = await loopback(wire, path, responses, caps, wire === 'openai_chat' ? { reasoningField: 'reasoning_content' } : {});
    try {
      const report = await service.testConnection({ providerId: 'acme', modelId: 'deepseek-flash' }, { kind: 'user' });
      assert.deepEqual([report.results.stream.outcome, report.results.tools.outcome, report.results.images.outcome], ['pass', 'pass', 'pass'], wire);
      assert.equal(report.results.tools.callIds.length, 2);
      assert.equal(server.requests.length, 4);
      const [, first, second, image] = server.requests.map((r) => r.body.toString('utf8'));
      assert.ok(first?.includes('"record_color"'), wire);
      assert.ok(second?.includes(replayMark) && second.includes('已记录'), `${wire}: ${second ?? ''}`);
      assert.ok(image?.includes(imageMark), `${wire}: 看图请求里没有 PNG`);
      const events: EventEnvelope[] = [];
      for await (const e of journal.read({ afterSeq: 0 })) events.push(e);
      assert.equal(events.filter((e) => e.type === 'model.call_finished').length, 4);
      assert.equal(events.filter((e) => e.type === 'provider.connection_tested').length, 1);
    } finally {
      await server.close();
    }
  }
});

test('03 第 10.1 节：模型只用文字回答、不调工具时，工具一项判 fail 并记下回了什么；答不出 red 时看图一项判 fail', async () => {
  const text = await loadCapture(CAPTURES, 'handwritten-openai_chat-text');
  const { server, service } = await loopback('openai_chat', '', [text, text, text], { input: { images: true } });
  try {
    const report = await service.testConnection({ providerId: 'acme', modelId: 'deepseek-flash' }, { kind: 'user' });
    assert.deepEqual([report.results.tools.outcome, report.results.images.outcome], ['fail', 'fail']);
    assert.deepEqual(report.results.tools.observed, { modelText: '你好！有什么可以帮你？ 👋' });
    assert.equal(server.requests.length, 3);
  } finally {
    await server.close();
  }
});

test('builtin.model-wires：清单登记两种写法，start 照清单交出', async () => {
  assert.deepEqual(modelWiresPlugin.manifest.contributes.map((c) => (c.kind === 'point' ? `${c.point}/${c.id}` : c.kind)), ['model_provider/anthropic_messages', 'model_provider/openai_chat']);
  const provided: string[] = [];
  const ctx = { provide: (point: string, impl: ModelProvider, id: string): boolean => { provided.push(`${point}/${id}/${impl.wireFormat}`); return true; }, log: { warn: () => undefined } };
  await modelWiresPlugin.start(ctx as never);
  assert.deepEqual(provided, ['model_provider/anthropic_messages/anthropic_messages', 'model_provider/openai_chat/openai_chat']);
});
