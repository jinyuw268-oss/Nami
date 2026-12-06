import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ModelRequest } from '@product/contracts';
import { coreEventCatalog, json, parseJson, type BlobRef, type EventEnvelope } from '@product/protocol';
import { FakeClock, MemoryJournal, ScriptedModel, SeededIds, SeededRandom, scriptedTarget, type ModelScript } from '@product/testkit';
import { runCall, type CallRoute } from '../src/call.js';
import { CLOUD_TIMEOUTS } from '../src/policy.js';
import { SECRET, testRedactor } from './helpers.js';

interface Rig { journal: MemoryJournal; clock: FakeClock; route: CallRoute; model: ScriptedModel; req: ModelRequest; deps: Parameters<typeof runCall>[0] }

async function rig(script: Omit<ModelScript, 'format' | 'name' | 'clock' | 'ids'>, reqOver: Partial<ModelRequest> = {}): Promise<Rig> {
  const full: ModelScript = { format: 1, name: 't', clock: { startAt: 1_767_225_600_000 }, ids: { seed: 1 }, ...script };
  const clock = new FakeClock(full.clock.startAt);
  const ids = new SeededIds({ seed: 1, clock });
  const journal = new MemoryJournal({
    clock, ids, catalog: coreEventCatalog, source: { plugin: 'builtin.models', version: '0.1.0' },
    projection: { projectionVersion: 'test', initial: () => ({}), apply: (state) => state },
  });
  const model = new ScriptedModel(full);
  const manifest: BlobRef = await journal.blobs.put(new TextEncoder().encode('{}'), 'application/json');
  const agentId = ids.next('agt');
  const req: ModelRequest = {
    model: { providerId: 'scripted', modelId: 'm' },
    system: '你是检索员',
    messages: [{ role: 'user', content: [{ type: 'text', text: '查一下天气' }] }],
    meta: { purpose: 'step', scope: { agentId }, actor: { kind: 'agent', agentId }, manifest, includes: { instructions: [], messages: [], reports: [], notices: [] } },
    ...reqOver,
  };
  const route: CallRoute = {
    transport: (r, t, ctx) => model.stream(r, t, ctx), wireFormat: 'test.scripted', target: scriptedTarget(full, 'm'),
    timeouts: { ...CLOUD_TIMEOUTS, noResponseMs: 30_000 },
  };
  return { journal, clock, route, model, req, deps: { journal, clock, ids, random: new SeededRandom(3), redactor: testRedactor() } };
}

const CAPS = { contextWindow: 64_000, maxOutput: 4_000, tools: true, images: false };

async function drive<T>(clock: FakeClock, p: Promise<T>, stepMs = 50, maxSteps = 5_000): Promise<T> {
  let settled = false;
  void Promise.allSettled([p]).then(() => { settled = true; }); // It's only for the back-scraping cycle, the result and the error.return p Hand it over.
  for (let i = 0; i < maxSteps && !settled; i += 1) await clock.advance(stepMs);
  return p;
}

async function all(journal: MemoryJournal): Promise<EventEnvelope[]> {
  const out: EventEnvelope[] = [];
  for await (const e of journal.read({ afterSeq: 0 })) out.push(e);
  return out;
}

async function blobText(journal: MemoryJournal, ref: BlobRef): Promise<string> {
  const opened = await journal.blobs.open(ref);
  if ('purged' in opened) return '';
  const chunks: Uint8Array[] = [];
  for await (const c of opened) chunks.push(c);
  return new TextDecoder().decode(Buffer.concat(chunks));
}

const types = (events: EventEnvelope[]): string[] => events.map((e) => e.type);

test('03 5.1、5.3：文字回复的事件顺序；call_started 带两份大块内容；片段的 offset 从 0 递增，完整回复带全文', async () => {
  const text = '今天北京晴，最高气温二十度，适合出门散步。'.repeat(3);
  const r = await rig({ models: { m: { caps: CAPS, turns: [{ id: 't1', reply: { text, usage: { input: 30, output: 40 }, pace: { chunkChars: 7, gapMs: 100 } } }] } } });
  const out = await drive(r.clock, runCall(r.deps, r.route, r.req, { signal: new AbortController().signal }));
  assert.ok(out.ok);
  const events = await all(r.journal);
  const ts = types(events);
  assert.equal(ts[0], 'model.call_started');
  assert.equal(ts[1], 'model.output_started');
  assert.deepEqual(ts.slice(-2), ['model.call_finished', 'usage.recorded']);
  assert.ok(ts.slice(2, -2).every((t) => t === 'model.output_delta') && ts.length > 5);
  assert.equal(events[0]?.blobs?.length, 2);
  assert.ok(events.every((e) => e.corr === out.response.callId));
  const offsets = events.filter((e) => e.type === 'model.output_delta').map((e) => (e.data as { offset: number }).offset);
  assert.equal(offsets[0], 0);
  assert.ok(offsets.every((o, i) => i === 0 || o > (offsets[i - 1] ?? 0)));
  const finished = events.find((e) => e.type === 'model.call_finished');
  const ref = finished?.blobs?.[0];
  assert.ok(ref !== undefined);
  const response = parseJson(await blobText(r.journal, ref), json());
  assert.ok(response.ok);
  assert.ok(JSON.stringify(response.value).includes(JSON.stringify(text)));
  assert.deepEqual(out.response.message.content, [{ type: 'text', text }]);
  assert.equal(out.response.usage.output, 40);
});

test('工具调用参数分三段送出，交给 04 的是原文解析的对象；不在请求工具里的名字标 unknown_tool', async () => {
  const tools = [{ name: 'web_search', description: '搜', inputSchema: { type: 'object', required: ['q'] } }];
  const r = await rig({ models: { m: { caps: CAPS, turns: [{ id: 't1', attempts: [{ stream: [
    { tool: { name: 'web_search', args: { q: '北京天气', top: 3 } }, split: 3 }, { toolRaw: { name: 'other', argsText: '{}' } }, { finish: 'tool_calls' },
  ] }] }] } } }, { tools });
  const out = await drive(r.clock, runCall(r.deps, r.route, r.req, { signal: new AbortController().signal }));
  assert.ok(out.ok);
  assert.deepEqual(out.response.toolCalls.map((c) => [c.name, c.status, c.args]), [['web_search', 'ok', { q: '北京天气', top: 3 }], ['other', 'unknown_tool', {}]]);
  assert.equal(out.response.stopReason, 'tool_calls');
});

test('03 6.3：503 带等待时间先失败、照它等再重试；重试是新的 callId，attempt 加一、retryOf 指向第一次、cause 指向 retry_scheduled', async () => {
  const r = await rig({ models: { m: { caps: CAPS, turns: [{ id: 't1', attempts: [{ fail: { status: 503, retryAfterMs: 3_000 } }, { stream: [{ text: '好了' }] }] }] } } });
  const out = await drive(r.clock, runCall(r.deps, r.route, r.req, { signal: new AbortController().signal }));
  assert.ok(out.ok);
  assert.equal(out.response.attempts, 2);
  const events = await all(r.journal);
  assert.deepEqual(types(events).slice(0, 4), ['model.call_started', 'model.call_failed', 'model.retry_scheduled', 'model.call_started']);
  const [first, failed, scheduled, second] = events;
  assert.deepEqual(failed?.data, { callId: (first?.data as { callId: string }).callId, stage: 'connect', kind: 'overloaded', status: 503, message: 'HTTP 503', retryable: true, willRetry: true, retryAfterMs: 3_000 });
  assert.equal((scheduled?.data as { delayMs: number }).delayMs, 3_000);
  const s2 = second?.data as { callId: string; attempt: number; retryOf: string };
  assert.equal(s2.attempt, 2);
  assert.equal(s2.retryOf, (first?.data as { callId: string }).callId);
  assert.notEqual(s2.callId, s2.retryOf);
  assert.equal(second?.cause, scheduled?.seq);
  assert.ok((second?.ts ?? 0) - (failed?.ts ?? 0) >= 3_000);
});

test('401 不重试：最终失败、retryable=false，没有 retry_scheduled', async () => {
  const r = await rig({ models: { m: { caps: CAPS, turns: [{ id: 't1', attempts: [{ fail: { status: 401, body: 'invalid key' } }] }] } } });
  const out = await drive(r.clock, runCall(r.deps, r.route, r.req, { signal: new AbortController().signal }));
  assert.ok(!out.ok);
  assert.deepEqual([out.failure.kind, out.failure.retryable, out.failure.attempts], ['auth', false, 1]);
  assert.deepEqual(types(await all(r.journal)), ['model.call_started', 'model.call_failed']);
});

test('03 6.2：输出开始后 30 秒没有任何字节按无响应超时失败（stage=stream），不自动重试；虚拟时间毫秒内跑完', async () => {
  const r = await rig({ models: { m: { caps: CAPS, turns: [{ id: 't1', attempts: [{ stream: [{ text: '开头' }, { hang: true }] }] }] } } });
  const out = await drive(r.clock, runCall(r.deps, r.route, r.req, { signal: new AbortController().signal }), 500);
  assert.ok(!out.ok);
  assert.deepEqual([out.failure.kind, out.failure.stage, out.failure.retryable], ['timeout', 'stream', true]);
  assert.match(out.failure.message, /无响应超时（已等 30 秒）/);
  const events = await all(r.journal);
  const failed = events.find((e) => e.type === 'model.call_failed');
  assert.deepEqual((failed?.data as { partial: unknown }).partial, { textLength: 2, toolCallsStarted: 0 });
  assert.ok(types(events).includes('usage.recorded'));
});

test('01 8.3：输出中途 1.5 秒没有新数据写 output_stalled，数据再来先写 output_resumed', async () => {
  const r = await rig({ models: { m: { caps: CAPS, turns: [{ id: 't1', attempts: [{ stream: [{ text: '一' }, { text: '二', gapMs: 2_000 }] }] }] } } });
  const out = await drive(r.clock, runCall(r.deps, r.route, r.req, { signal: new AbortController().signal }));
  assert.ok(out.ok);
  const ts = types(await all(r.journal));
  const stalled = ts.indexOf('model.output_stalled');
  assert.ok(stalled > 0 && ts.indexOf('model.output_resumed') > stalled);
});

test('03 5.1：取消时写 call_failed（cancelled，带 cancelReason），之后不再有这次调用的事件', async () => {
  const r = await rig({ models: { m: { caps: CAPS, turns: [{ id: 't1', attempts: [{ stream: [{ text: '开头' }, { hang: true }] }] }] } } });
  const ctl = new AbortController();
  const p = runCall(r.deps, r.route, r.req, { signal: ctl.signal });
  await r.clock.advance(1_000);
  ctl.abort('stop');
  const out = await drive(r.clock, p);
  assert.ok(!out.ok);
  assert.equal(out.failure.kind, 'cancelled');
  const before = await all(r.journal);
  const failed = before.find((e) => e.type === 'model.call_failed')?.data as { cancelReason?: string; willRetry: boolean };
  assert.deepEqual([failed.cancelReason, failed.willRetry], ['stop', false]);
  await r.clock.advance(60_000);
  assert.equal((await all(r.journal)).length, before.length);
});

test('准备阶段失败不联网、不写事件：能力为“不支持”的看图；guard 不成立', async () => {
  const image: ModelRequest['messages'][number] = { role: 'user', content: [{ type: 'image', image: { hash: 'a'.repeat(64), size: 1, mime: 'image/png' } }] };
  const r = await rig({ models: { m: { caps: CAPS, turns: [{ id: 't1', reply: { text: 'x' } }] } } }, { messages: [image] });
  const out = await drive(r.clock, runCall(r.deps, r.route, r.req, { signal: new AbortController().signal }));
  assert.ok(!out.ok);
  assert.deepEqual([out.failure.kind, out.failure.stage, out.failure.failedSeq], ['capability_missing', 'prepare', undefined]);
  const g = await rig({ models: { m: { caps: CAPS, turns: [{ id: 't1', reply: { text: 'x' } }] } } });
  const guarded = await drive(g.clock, runCall(g.deps, g.route, g.req, { signal: new AbortController().signal, guard: () => ({ reject: '已停止' }) }));
  assert.ok(!guarded.ok);
  assert.deepEqual([guarded.failure.kind, guarded.failure.stage, guarded.failure.failedSeq], ['cancelled', 'prepare', undefined]);
  assert.deepEqual([...await all(r.journal), ...await all(g.journal)], []);
});

test('[Z-540] 外来内容短名原样写进 model.call_started；没有或空数组就省略字段', async () => {
  const sources = [{ kind: 'attachment' as const, label: '报错截图.png' }, { kind: 'mcp' as const, label: 'docs' }];
  const script = { models: { m: { caps: CAPS, turns: [{ id: 't1', reply: { text: '好' } }] } } };
  const plain = await rig(script);
  const plainOut = await drive(plain.clock, runCall(plain.deps, plain.route, plain.req, { signal: new AbortController().signal }));
  assert.ok(plainOut.ok);
  const plainStarted = (await all(plain.journal))[0];
  assert.equal(plainStarted?.type, 'model.call_started');
  assert.equal('sources' in (plainStarted?.data as object), false);
  const withSources = await rig(script, { meta: { ...plain.req.meta, sources } });
  const out = await drive(withSources.clock, runCall(withSources.deps, withSources.route, withSources.req, { signal: new AbortController().signal }));
  assert.ok(out.ok);
  const started = (await all(withSources.journal))[0];
  assert.deepEqual((started?.data as { sources?: unknown }).sources, sources);
  const empty = await rig(script, { meta: { ...plain.req.meta, sources: [] } });
  const emptyOut = await drive(empty.clock, runCall(empty.deps, empty.route, empty.req, { signal: new AbortController().signal }));
  assert.ok(emptyOut.ok);
  assert.equal('sources' in ((await all(empty.journal))[0]?.data as object), false);
});

test('I-17：请求和输出里的假密钥（输出切成碎片）不出现在任何事件和大块内容里；model_input 的替换次数记进 redactions', async () => {
  const r = await rig({ models: { m: { caps: CAPS, turns: [{ id: 't1', reply: { text: `key is ${SECRET} ok`, pace: { chunkChars: 5 } } }] } } },
    { messages: [{ role: 'user', content: [{ type: 'text', text: `用这个 ${SECRET}` }] }] });
  const out = await drive(r.clock, runCall(r.deps, r.route, r.req, { signal: new AbortController().signal }));
  assert.ok(out.ok);
  const events = await all(r.journal);
  assert.equal((events[0]?.data as { redactions: number }).redactions, 1);
  assert.ok(!JSON.stringify(events).includes(SECRET));
  for (const e of events) for (const b of e.blobs ?? []) assert.ok(!(await blobText(r.journal, b)).includes(SECRET), e.type);
  assert.deepEqual(out.response.message.content, [{ type: 'text', text: 'key is [已隐去：provider:scripted] ok' }]);
});
