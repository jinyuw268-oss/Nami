// When the connection is tested wrong, bring the original words from the service provider: error The option.message, replace the saved key, intercept 200 words.
// Only failure is the service provider returning.HTTP State code or service provider error code) does; failure of the product's own judgement (failure to return in stream, time out, preparation phase) does not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Contributed, ModelProvider, SecretRedactor, SecretStore } from '@product/contracts';
import { coreEventCatalog, type EventEnvelope, type ProviderConfig } from '@product/protocol';
import { FakeClock, MemoryJournal, SeededIds, SeededRandom, startFixtureServer, type CaptureResponse } from '@product/testkit';
import { anthropicMessages } from '../src/adapters/anthropic.js';
import { openaiChat } from '../src/adapters/openai-chat.js';
import { createModels } from '../src/admin.js';
import { createHttpTransport } from '../src/http.js';
import { SECRET, testRedactor } from './helpers.js';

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

function errorResponse(status: number, body: unknown): CaptureResponse {
  return { status, headers: { 'content-type': 'application/json' }, chunks: [{ t: 0, bytes: new TextEncoder().encode(JSON.stringify(body)) }] };
}

test('Z-495：服务商回了错误，那一项的 message 是原话（已保存的密钥替换掉、截到 200 字）；本产品自己判的失败没有 message', async () => {
  const said = `Insufficient Balance for key ${SECRET}. ${'请先充值再试。'.repeat(40)}`;
  const notStreamed: CaptureResponse = { status: 200, headers: { 'content-type': 'application/json' }, chunks: [{ t: 0, bytes: new TextEncoder().encode('{"id":"x","choices":[]}') }] };
  const server = await startFixtureServer({
    responses: [errorResponse(402, { error: { message: said, type: 'insufficient_balance' } }), notStreamed], clock: { now: () => 0, sleep: async () => {} },
  });
  const clock = new FakeClock(START);
  const ids = new SeededIds({ seed: 5, clock });
  const journal = new MemoryJournal({
    clock, ids, catalog: coreEventCatalog, source: { plugin: 'builtin.models', version: '0.1.0' },
    projection: { projectionVersion: 'test', initial: () => ({}), apply: (state) => state },
  });
  const store = secrets();
  const { service } = await createModels({
    journal, clock, ids, random: new SeededRandom(5), secrets: store, providers: () => wires, priceSources: () => [],
    catalog: { catalogVersion: 't', checkedAt: 't', providers: [] }, allowScripted: false, http: createHttpTransport({ secrets: store, blobs: journal.blobs }),
  });
  const cfg: ProviderConfig = {
    providerId: 'acme', displayName: 'Acme', kind: 'cloud', enabled: true, origin: 'custom', brand: 'acme', defaultAvatar: null,
    wireFormat: 'openai_chat', baseUrl: server.url, auth: { scheme: 'api_key', secretSlot: SLOT }, compat: {},
    models: [{ modelId: 'm', displayName: 'M', enabled: true, caps: { user: { contextWindow: 64_000, maxOutputTokens: 4_000, input: { images: false } } } }],
  };
  assert.ok((await service.saveProvider(cfg, { kind: 'user' })).ok);
  try {
    const { stream, tools, images } = (await service.testConnection({ providerId: 'acme', modelId: 'm' }, { kind: 'user' })).results;
    assert.deepEqual([stream.outcome, stream.failure, tools.outcome, tools.failure, images.outcome, images.failure], ['error', 'quota', 'error', 'protocol', 'error', 'capability_missing']);
    assert.equal(stream.message, said.replaceAll(SECRET, '[已隐去：provider:scripted]').slice(0, 200));
    assert.equal(tools.message, undefined, '“该服务没有按流式返回”是本产品判的');
    assert.equal(images.message, undefined, '准备阶段就失败了，没问服务商');
    assert.equal(server.requests.length, 2);
    const events: EventEnvelope[] = [];
    for await (const e of journal.read({ afterSeq: 0 })) events.push(e);
    assert.equal(JSON.stringify(events).includes(SECRET), false);
  } finally {
    await server.close();
  }
});

test('Z-495：错误体没写 message 时，不把本产品补的“服务返回 HTTP …”当成原话', async () => {
  const server = await startFixtureServer({
    responses: [errorResponse(500, { error: { type: 'api_error' } }), errorResponse(400, {})],
    clock: { now: () => 0, sleep: async () => {} },
  });
  const clock = new FakeClock(START);
  const ids = new SeededIds({ seed: 6, clock });
  const journal = new MemoryJournal({
    clock, ids, catalog: coreEventCatalog, source: { plugin: 'builtin.models', version: '0.1.0' },
    projection: { projectionVersion: 'test', initial: () => ({}), apply: (state) => state },
  });
  const store = secrets();
  const { service } = await createModels({
    journal, clock, ids, random: new SeededRandom(6), secrets: store, providers: () => wires, priceSources: () => [],
    catalog: { catalogVersion: 't', checkedAt: 't', providers: [] }, allowScripted: false, http: createHttpTransport({ secrets: store, blobs: journal.blobs }),
  });
  const cfg: ProviderConfig = {
    providerId: 'acme', displayName: 'Acme', kind: 'cloud', enabled: true, origin: 'custom', brand: 'acme', defaultAvatar: null,
    wireFormat: 'openai_chat', baseUrl: server.url, auth: { scheme: 'api_key', secretSlot: SLOT }, compat: {},
    models: [{ modelId: 'm', displayName: 'M', enabled: true, caps: { user: { contextWindow: 64_000, maxOutputTokens: 4_000, input: { images: false } } } }],
  };
  assert.ok((await service.saveProvider(cfg, { kind: 'user' })).ok);
  try {
    const { stream, tools } = (await service.testConnection({ providerId: 'acme', modelId: 'm' }, { kind: 'user' })).results;
    assert.deepEqual([stream.outcome, stream.failure, tools.outcome, tools.failure], ['error', 'overloaded', 'error', 'invalid_request']);
    assert.equal(stream.message, undefined);
    assert.equal(tools.message, undefined);
  } finally {
    await server.close();
  }
});
