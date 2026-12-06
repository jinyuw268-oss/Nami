// I'm talking to you in script.HTTP False Model (Phone Model)testkit It's...startScriptedServer) received real model access on 1-3 (wire off), 1-9 (delegate key), 1-14 not in half.
// 127.0.0.1; key only fakeSecret ().
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Contributed, ModelProvider, ModelRequest } from '@product/contracts';
import { anthropicMessages, createHttpTransport, createModels, openaiChat, type ModelService } from '@product/models';
import { coreEventCatalog, type ActorRef, type EventEnvelope, type EventType, type ModelTimeouts, type PayloadOf } from '@product/protocol';
import { createSecrets } from '@product/secrets';
import {
  FakeClock, MemoryJournal, SCRIPTED_HTTP_SLOT, SeededIds, SeededRandom, fakeSecret, scriptedHttpConfig, startFaultProxy, startScriptedServer,
  tempDir, type Fault, type FaultProxy, type ModelScript, type ScriptedServer,
} from '@product/testkit';
import { loadModelScript } from '../../model-scripts/load.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const isEvent = <T extends EventType>(e: EventEnvelope, type: T): e is EventEnvelope<T> & { data: PayloadOf<T> } => e.type === type;
const USER: ActorRef = { kind: 'user' };
const START = 1_767_225_600_000;
const instant = { now: () => START, sleep: async (): Promise<void> => {} };
const wires: Contributed<ModelProvider>[] = [anthropicMessages, openaiChat].map((impl) => ({
  plugin: 'builtin.model-wires', id: impl.wireFormat, title: impl.displayName, trust: 'builtin', meta: null, impl,
}));

interface Rig {
  clock: FakeClock; journal: MemoryJournal; service: ModelService; server: ScriptedServer; proxy?: FaultProxy;
  removeKey(): Promise<void>; close(): Promise<void>;
}

async function rig(script: ModelScript, opts: { faults?: Fault[]; timeouts?: Partial<ModelTimeouts> } = {}): Promise<Rig> {
  const clock = new FakeClock(START);
  const ids = new SeededIds({ seed: 7, clock });
  const journal = new MemoryJournal({
    clock, ids, catalog: coreEventCatalog, source: { plugin: 'builtin.models', version: '0.1.0' },
    projection: { projectionVersion: 'test', initial: () => ({}), apply: (state) => state },
  });
  const dataDir = tempDir('scripted-http');
  const secrets = await createSecrets({
    dataDir, clock, secureRandom: { bytes: (n) => new Uint8Array(randomBytes(n)) },
    journal: { append: (drafts, o) => journal.appendAs({ plugin: 'builtin.secrets', version: '0.1.0' }, drafts, o) },
  });
  await secrets.set(SCRIPTED_HTTP_SLOT, fakeSecret('scripted-http'), USER);
  const server = await startScriptedServer({ script, clock: instant });
  const proxy = opts.faults === undefined ? undefined : await startFaultProxy({ target: { port: server.port }, faults: opts.faults, clock });
  const { service, stop } = await createModels({
    journal, clock, ids, random: new SeededRandom(7), secrets, providers: () => wires, priceSources: () => [],
    catalog: { catalogVersion: 't', checkedAt: 't', providers: [] }, allowScripted: false,
    http: createHttpTransport({ secrets, blobs: journal.blobs }),
  });
  const saved = await service.saveProvider(scriptedHttpConfig(script, (proxy ?? server).url, opts.timeouts === undefined ? {} : { timeouts: opts.timeouts }), USER);
  assert.ok(saved.ok, JSON.stringify(saved));
  return {
    clock, journal, service, server, ...(proxy === undefined ? {} : { proxy }),
    removeKey: async () => { await secrets.remove(SCRIPTED_HTTP_SLOT, USER); },
    close: async () => {
      stop();
      await proxy?.close();
      await server.close();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

async function request(r: Rig, modelId: string, messages: ModelRequest['messages'], tools: ModelRequest['tools'] = []): Promise<ModelRequest> {
  const manifest = await r.journal.blobs.put(new TextEncoder().encode('{}'), 'application/json');
  return {
    model: { providerId: 'scripted-http', modelId }, system: '你是助手', messages, tools, maxOutputTokens: 1024,
    meta: { purpose: 'step', scope: {}, actor: USER, manifest, includes: { instructions: [], messages: [], reports: [], notices: [] } },
  };
}

async function events(r: Rig): Promise<EventEnvelope[]> {
  const out: EventEnvelope[] = [];
  for await (const e of r.journal.read({ afterSeq: 0 })) out.push(e);
  return out;
}

const NOTES_TOOLS: ModelRequest['tools'] = [
  { name: 'fs_write', description: '写文件', inputSchema: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] } },
  { name: 'deliver', description: '交付', inputSchema: { type: 'object', properties: { summary: { type: 'string' } }, required: ['summary'] } },
];
const ASK = { role: 'user' as const, content: [{ type: 'text' as const, text: '在工作文件夹里新建 notes.txt，写三行今天的待办' }] };

test('1-notes 经 HTTP：两轮都照脚本回（写文件、交付），密钥在请求头里，脚本没有违例', async () => {
  const r = await rig(loadModelScript(REPO_ROOT, '1-notes'));
  try {
    const first = await r.service.call(await request(r, 'solo', [ASK], NOTES_TOOLS), { signal: new AbortController().signal });
    assert.ok(first.ok, JSON.stringify(first));
    assert.deepEqual(first.response.toolCalls.map((c) => [c.name, c.args]), [['fs_write', { path: 'notes.txt', content: '1. 回复邮件\n2. 整理发票\n3. 写周报\n' }]]);
    assert.equal(first.response.stopReason, 'tool_calls');
    const call = first.response.toolCalls[0];
    assert.ok(call !== undefined);
    const second = await r.service.call(await request(r, 'solo', [
      ASK, first.response.message,
      { role: 'tool', content: [{ type: 'tool_result', toolCallId: call.toolCallId, providerCallId: call.providerCallId, content: [{ type: 'text', text: '已写入' }], isError: false }] },
    ], NOTES_TOOLS), { signal: new AbortController().signal });
    assert.ok(second.ok, JSON.stringify(second));
    assert.deepEqual(second.response.toolCalls.map((c) => c.name), ['deliver']);
    assert.deepEqual(r.server.violations, []);
    assert.equal(r.server.requests.length, 2);
    assert.ok(r.server.requests.every((q) => q.path === '/v1/messages' && q.headers['x-api-key']?.startsWith('FAKE')), JSON.stringify(r.server.requests.map((q) => q.path)));
    const types = (await events(r)).map((e) => e.type);
    assert.equal(types.filter((t) => t === 'model.call_finished').length, 2, types.join(','));
  } finally {
    await r.close();
  }
});

test('1-3 断网：第二次调用的连接被 blackhole 吞掉，超时设 30 秒，35 秒的判定窗内记录里有 model.call_failed（timeout）', async () => {
  const thirty = 30_000;
  const r = await rig(loadModelScript(REPO_ROOT, '1-notes'), {
    faults: [{ kind: 'pass' }, { kind: 'blackhole' }], timeouts: { connectMs: thirty, firstOutputMs: thirty, noResponseMs: thirty },
  });
  const proxy = r.proxy;
  assert.ok(proxy !== undefined);
  const stop = new AbortController();
  try {
    const first = await r.service.call(await request(r, 'solo', [ASK], NOTES_TOOLS), { signal: stop.signal });
    assert.ok(first.ok, JSON.stringify(first));
    const pending = r.service.call(await request(r, 'solo', [ASK, { role: 'user', content: [{ type: 'text', text: '再写一遍' }] }], NOTES_TOOLS), { signal: stop.signal });
    await proxy.received(1, 1);
    const sentAt = r.clock.now();
    await r.clock.advance(thirty + 5_000);
    const failed = (await events(r)).filter((e) => isEvent(e, 'model.call_failed'));
    assert.equal(failed.length, 1, '35 秒内应当有一条失败记录');
    const f = failed[0];
    assert.ok(f !== undefined && isEvent(f, 'model.call_failed'));
    assert.equal(f.data.kind, 'timeout');
    assert.ok(f.ts - sentAt <= thirty + 5_000, `失败记录在发出后 ${f.ts - sentAt} 毫秒才写`);
    assert.deepEqual(proxy.connections.map((c) => c.fault), ['pass', 'blackhole']);
    stop.abort();
    const out = await pending;
    assert.equal(out.ok, false);
  } finally {
    stop.abort();
    await r.close();
  }
});

test('1-9 删掉密钥：调用以 missing_credentials 在准备阶段失败，提示“未配置密钥”，夹具服务器一个请求都没收到', async () => {
  const r = await rig(loadModelScript(REPO_ROOT, '1-notes'));
  try {
    await r.removeKey();
    const out = await r.service.call(await request(r, 'solo', [ASK], NOTES_TOOLS), { signal: new AbortController().signal });
    assert.equal(out.ok, false);
    assert.ok(!out.ok);
    assert.equal(out.failure.kind, 'missing_credentials');
    assert.equal(out.failure.stage, 'prepare');
    assert.equal(out.failure.attempts, 0);
    assert.equal(out.failure.message, '未配置密钥');
    assert.equal(r.server.requests.length, 0);
    assert.equal((await events(r)).some((e) => e.type === 'model.call_started'), false);
  } finally {
    await r.close();
  }
});

test('Z-489：请求和脚本对不上，脚本服务器立刻回 500、正文写明哪里对不上并记一条违例；模型接入不再自动重试', { timeout: 10_000 }, async () => {
  const r = await rig(loadModelScript(REPO_ROOT, '1-notes'));
  try {
    const out = await r.service.call(await request(r, 'solo', [{ role: 'user', content: [{ type: 'text', text: '随便聊聊' }] }], NOTES_TOOLS), { signal: new AbortController().signal });
    assert.ok(!out.ok);
    assert.deepEqual([out.failure.kind, out.failure.status, out.failure.attempts], ['overloaded', 500, 1]);
    assert.match(out.failure.message, /write-notes 轮的断言不满足：请求里没有“notes\.txt”/);
    assert.equal(r.server.requests.length, 1);
    assert.equal(r.server.violations.length, 1);
  } finally {
    await r.close();
  }
});

test('Z-489：工具参数和请求里的工具定义对不上，也在开始回话之前回 500，不回到一半断开', { timeout: 10_000 }, async () => {
  const script: ModelScript = {
    format: 1, name: 'args', clock: { startAt: START }, ids: { seed: 9 },
    models: { m: { caps: { contextWindow: 64_000, maxOutput: 4_000, tools: true, images: false }, turns: [{ id: 'w', reply: { text: '我来写。', toolCalls: [{ name: 'fs_write', args: { path: 'a.txt' } }] } }] } },
  };
  const r = await rig(script);
  try {
    const out = await r.service.call(await request(r, 'm', [ASK], NOTES_TOOLS), { signal: new AbortController().signal });
    assert.ok(!out.ok);
    assert.deepEqual([out.failure.kind, out.failure.status, out.failure.attempts], ['overloaded', 500, 1]);
    assert.match(out.failure.message, /工具 fs_write 缺参数 content/);
    assert.equal((await events(r)).some((e) => e.type === 'model.output_started'), false);
    assert.equal(r.server.violations.length, 1);
  } finally {
    await r.close();
  }
});

test('1-14（不用真实模型的一半）1-no-images：模型声明不能看图，带图的请求在准备阶段以 capability_missing 失败并写明原因，不发请求', async () => {
  const r = await rig(loadModelScript(REPO_ROOT, '1-no-images'));
  try {
    const image = await r.journal.blobs.put(Uint8Array.of(0x89, 0x50, 0x4e, 0x47), 'image/png');
    const out = await r.service.call(await request(r, 'blind', [{ role: 'user', content: [{ type: 'text', text: '这张图里有什么？' }, { type: 'image', image }] }]), { signal: new AbortController().signal });
    assert.ok(!out.ok);
    assert.equal(out.failure.kind, 'capability_missing');
    assert.equal(out.failure.stage, 'prepare');
    assert.equal(out.failure.retryable, false);
    assert.equal(out.failure.message, '该模型不支持看图');
    assert.equal(r.server.requests.length, 0);
    assert.deepEqual(r.server.violations, []);
    assert.equal((await events(r)).some((e) => e.type === 'model.call_started'), false);
  } finally {
    await r.close();
  }
});
