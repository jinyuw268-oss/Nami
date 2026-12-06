import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BlobStore, Clock, ModelProvider, ProviderStreamEvent, SecretStore } from '@product/contracts';
import type { ProtocolId, ProviderConfig } from '@product/protocol';
import { loadCapture, startFaultProxy, startFixtureServer, type CaptureResponse, type FixtureServer } from '@product/testkit';
import { AnthropicParser } from '../src/adapters/anthropic-stream.js';
import { anthropicMessages } from '../src/adapters/anthropic.js';
import { openaiChat } from '../src/adapters/openai-chat.js';
import { createHttpTransport, type HttpTransportDeps } from '../src/http.js';
import { CAPTURES, SECRET, httpTarget, replayCapture, summarize, testRequest } from './helpers.js';

// Plugin server only listens to 127.0.0.1; playbacks vary t The interval.
const instant: Clock = { now: () => 0, sleep: async () => {} };

const secrets: Pick<SecretStore, 'use'> = {
  use: async <T>(slot: string, fn: (value: string) => Promise<T>): Promise<T | { missing: true }> => (slot === 'provider:acme' ? fn(SECRET) : { missing: true }),
};
const PNG = Uint8Array.of(0x89, 0x50, 0x4e, 0x47);
const blobs: Pick<BlobStore, 'open'> = {
  open: async () => (async function* () { yield PNG; })(),
};

function config(wireFormat: ProtocolId, baseUrl: string, over: Partial<ProviderConfig> = {}): ProviderConfig {
  return {
    providerId: 'acme', displayName: 'Acme', kind: 'cloud', enabled: true, origin: 'custom', brand: 'acme', defaultAvatar: null,
    wireFormat, baseUrl, auth: { scheme: 'api_key', secretSlot: 'provider:acme' }, compat: {}, models: [], ...over,
  };
}

async function collect(provider: ModelProvider, cfg: ProviderConfig, deps: Partial<HttpTransportDeps> = {}, compat = {}): Promise<ProviderStreamEvent[]> {
  const transport = createHttpTransport({ secrets, blobs, ...deps })(provider, cfg);
  const out: ProviderStreamEvent[] = [];
  const target = httpTarget(cfg.wireFormat, { baseUrl: cfg.baseUrl, compat });
  for await (const ev of transport(testRequest(), target, { signal: new AbortController().signal, clock: instant })) out.push(ev);
  return out;
}

async function serve(...names: string[]): Promise<FixtureServer> {
  const responses: CaptureResponse[] = [];
  for (const n of names) responses.push(await loadCapture(CAPTURES, n));
  return startFixtureServer({ responses, clock: instant });
}

test('Z-419：给了 fetch 就经它发（真实接口测试经它录原始流），结果与直接发相同', async () => {
  const server = await serve('handwritten-openai_chat-text', 'handwritten-openai_chat-text');
  try {
    const seen: string[] = [];
    const tapped: typeof fetch = (input, init) => {
      seen.push(String(input));
      return fetch(input, init);
    };
    const viaTap = await collect(openaiChat, config('openai_chat', server.url), { fetch: tapped });
    assert.deepEqual(seen, [`${server.url}/chat/completions`]);
    assert.deepEqual(summarize(viaTap), summarize(await collect(openaiChat, config('openai_chat', server.url))));
  } finally {
    await server.close();
  }
});

test('4.1 经回环 HTTP 回放 text 夹具：先 meta（收到响应头），其余与直接喂解析器相同；请求带 x-api-key 与版本头', async () => {
  const server = await serve('handwritten-anthropic_messages-text');
  try {
    const events = await collect(anthropicMessages, config('anthropic_messages', `${server.url}/anthropic`), {}, { extraHeaders: { 'X-Trace': 't1', Authorization: 'Bearer evil' } });
    assert.deepEqual(events[0], { t: 'meta' });
    const direct = summarize(await replayCapture(new AnthropicParser(), 'handwritten-anthropic_messages-text'));
    const viaHttp = summarize(events.slice(1));
    assert.deepEqual({ ...viaHttp, keepalives: 0 }, { ...direct, keepalives: 0 });
    const r = server.requests[0];
    assert.equal(r?.path, '/anthropic/v1/messages');
    assert.equal(r?.headers['x-api-key'], SECRET);
    assert.equal(r?.headers['anthropic-version'], '2026-10-21');
    assert.equal(r?.headers['x-trace'], 't1');
    assert.equal(r?.headers['authorization'], undefined);
  } finally {
    await server.close();
  }
});

test('6.1 非 2xx：错误体按写法归类，目录的 errorRules 再细分；Chat 写法用 Bearer', async () => {
  const server = await serve('handwritten-openai_chat-http-402', 'handwritten-anthropic_messages-http-400');
  try {
    const chat = await collect(openaiChat, config('openai_chat', server.url));
    assert.deepEqual(chat, [{ t: 'error', info: { kind: 'quota', status: 402, providerCode: 'handwritten_unknown', message: 'Insufficient Balance' } }]);
    assert.equal(server.requests[0]?.headers['authorization'], `Bearer ${SECRET}`);
    const rules = () => [{ kind: 'context_overflow' as const, status: 400, messageIncludes: 'at least one message' }];
    const anth = await collect(anthropicMessages, config('anthropic_messages', server.url), { errorRules: rules });
    assert.equal(anth[0]?.t === 'error' ? anth[0].info.kind : '', 'context_overflow');
  } finally {
    await server.close();
  }
});

test('4.1 末条：200 却回了完整的 JSON 回复 → protocol“该服务没有按流式返回”', async () => {
  const server = await serve('handwritten-openai_chat-json-not-stream');
  try {
    assert.deepEqual(await collect(openaiChat, config('openai_chat', server.url)), [{ t: 'error', info: { kind: 'protocol', message: '该服务没有按流式返回' } }]);
  } finally {
    await server.close();
  }
});

test('6.2 字节上限：超过就断开，按 protocol 失败，消息写明“返回内容超过 32 MB”', async () => {
  const server = await serve('handwritten-openai_chat-text');
  try {
    const events = await collect(openaiChat, config('openai_chat', server.url), { maxCallBytes: 300 });
    assert.deepEqual(events.at(-1), { t: 'error', info: { kind: 'protocol', message: '返回内容超过 32 MB' } });
  } finally {
    await server.close();
  }
});

test('9.4 不跟随重定向：3xx 按 http 失败，只发一次', async () => {
  const redirect: CaptureResponse = { status: 302, headers: { location: 'https://evil.example/' }, chunks: [] };
  const server = await startFixtureServer({ responses: [redirect, redirect], clock: instant });
  try {
    const events = await collect(openaiChat, config('openai_chat', server.url));
    assert.equal(events[0]?.t === 'error' ? events[0].info.kind : '', 'http');
    assert.equal(server.requests.length, 1);
  } finally {
    await server.close();
  }
});

test('Z-466：明文 http 的地址照配置发密钥，不分本机、局域网、公网，只发往配置的地址（换进记录用的 fetch，不联网）', async () => {
  for (const base of ['http://127.0.0.1:1', 'http://192.168.1.2', 'http://10.0.0.1', 'http://203.0.113.5']) {
    const sent: { url: string; auth: string | null }[] = [];
    const recording: typeof fetch = async (input, init) => {
      sent.push({ url: String(input), auth: new Headers(init?.headers).get('authorization') });
      return new Response('{"error":{"message":"到此为止"}}', { status: 400, headers: { 'content-type': 'application/json' } });
    };
    const events = await collect(openaiChat, config('openai_chat', base), { fetch: recording });
    assert.deepEqual(sent, [{ url: `${base}/chat/completions`, auth: `Bearer ${SECRET}` }], base);
    assert.equal(events[0]?.t === 'error' ? events[0].info.kind : '', 'invalid_request', base);
  }
});

test('密钥位里没有值 → missing_credentials，不发请求', async () => {
  const server = await serve('handwritten-openai_chat-text');
  try {
    const events = await collect(openaiChat, config('openai_chat', server.url, { auth: { scheme: 'api_key', secretSlot: 'provider:other' } }));
    assert.deepEqual(events, [{ t: 'error', info: { kind: 'missing_credentials', message: '未配置密钥' } }]);
    assert.equal(server.requests.length, 0);
  } finally {
    await server.close();
  }
});

test('图片：传输从大块内容取出字节，按 base64 交给内置适配器', async () => {
  const server = await serve('handwritten-openai_chat-text');
  try {
    const transport = createHttpTransport({ secrets, blobs })(openaiChat, config('openai_chat', server.url, { auth: { scheme: 'none' } }));
    const req = testRequest({ messages: [{ role: 'user', content: [{ type: 'image', image: { hash: 'h', size: 4, mime: 'image/png' } }] }] });
    for await (const ev of transport(req, httpTarget('openai_chat', { baseUrl: server.url }), { signal: new AbortController().signal, clock: instant })) assert.ok(ev);
    assert.match(server.requests[0]?.body.toString('utf8') ?? '', new RegExp(`data:image/png;base64,${Buffer.from(PNG).toString('base64')}`));
  } finally {
    await server.close();
  }
});

test('Z-393：只实现 buildRequest 的第三方写法也拿到取出的图片（第三个参数），不再一律 capability_missing', async () => {
  const server = await serve('handwritten-openai_chat-text');
  try {
    const { buildRequest, createParser, classifyError } = openaiChat;
    assert.ok(buildRequest && createParser && classifyError);
    const thirdParty: ModelProvider = { wireFormat: 'openai_chat', displayName: '第三方', buildRequest, createParser, classifyError };
    const transport = createHttpTransport({ secrets, blobs })(thirdParty, config('openai_chat', server.url, { auth: { scheme: 'none' } }));
    const req = testRequest({ messages: [{ role: 'user', content: [{ type: 'image', image: { hash: 'h', size: 4, mime: 'image/png' } }] }] });
    const kinds: string[] = [];
    for await (const ev of transport(req, httpTarget('openai_chat', { baseUrl: server.url }), { signal: new AbortController().signal, clock: instant })) {
      if (ev.t === 'error') kinds.push(ev.info.kind);
    }
    assert.deepEqual(kinds, []);
    assert.match(server.requests[0]?.body.toString('utf8') ?? '', new RegExp(`data:image/png;base64,${Buffer.from(PNG).toString('base64')}`));
  } finally {
    await server.close();
  }
});

test('故障代理：回复转到一半被重置 → 传输抛错（runCall 记 network），已收到的事件照交', async () => {
  const server = await serve('handwritten-openai_chat-text');
  const proxy = await startFaultProxy({ target: { port: server.port }, faults: [{ kind: 'cut_after', bytes: 400, end: 'reset' }], clock: instant });
  try {
    const transport = createHttpTransport({ secrets, blobs })(openaiChat, config('openai_chat', proxy.url));
    const seen: string[] = [];
    await assert.rejects(async () => {
      for await (const ev of transport(testRequest(), httpTarget('openai_chat', { baseUrl: proxy.url }), { signal: new AbortController().signal, clock: instant })) seen.push(ev.t);
    });
    assert.equal(seen[0], 'meta');
    assert.equal(seen.includes('finish'), false);
  } finally {
    await proxy.close();
    await server.close();
  }
});
