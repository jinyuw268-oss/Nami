// ModelGateway* The present document was not edited before being sent to the United Nations translation services.E-12: Model access to the body configuration ScriptedModel, FakeModelGateway Run the same team.
// Each example is given to a script and a dissensitizer that recognizes only one false key, and the realization is that they are connected to a usable model and returned to them.
// I-22 It's"Snippets are complete."Read Snippet Text(CR-12) here only check the deviations; the ciphers are replay-check Check.
import assert from 'node:assert/strict';
import type { Journal, ModelGateway, ModelRequest, Redacted, RedactStream, SecretHit, SecretRedactor } from '@product/contracts';
import type { BlobRef, EventEnvelope, JsonValue, ModelRef } from '@product/protocol';
import { defineContract, type ContractEnv } from '../core/contract.js';
import { fakeSecret } from '../core/fake-secret.js';
import type { ModelScript, ScriptedModelDef } from './scripted.js';

export interface GatewayHarness {
  gateway: ModelGateway;
  journal: Pick<Journal, 'read' | 'blobs'>;
  ref(modelId: string): ModelRef;
}
export type GatewayFactory = (script: ModelScript, opts: { redactor: SecretRedactor; env: ContractEnv }) => Promise<GatewayHarness>;

const SECRET = fakeSecret('contract-model-key');
const CAPS: ScriptedModelDef['caps'] = { contextWindow: 64_000, maxOutput: 4_000, tools: true, images: false };

/** Only admit it.SECRET Dissensitizers; end-of-life during flow L-1 characters*/
export function contractRedactor(secret = SECRET): SecretRedactor {
  const label = '[已隐去]';
  const redact = (text: string): Redacted<string> => {
    const hits: SecretHit[] = [];
    for (let at = text.indexOf(secret); at !== -1; at = text.indexOf(secret, at + secret.length)) hits.push({ kind: 'stored', match: 'full', start: at, end: at + secret.length });
    return { value: text.split(secret).join(label), hits };
  };
  const walk = (v: JsonValue, hits: SecretHit[]): JsonValue => {
    if (typeof v === 'string') {
      const r = redact(v);
      hits.push(...r.hits);
      return r.value;
    }
    if (Array.isArray(v)) return v.map((x) => walk(x, hits));
    if (v === null || typeof v !== 'object') return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [redact(k).value, walk(x, hits)]));
  };
  return {
    version: '1', check: (text) => redact(text).hits, redact: (text) => redact(text),
    redactJson: (value) => {
      const hits: SecretHit[] = [];
      return { value: walk(value, hits), hits };
    },
    stream: (): RedactStream => {
      let pending = '';
      const hits: SecretHit[] = [];
      const take = (all: boolean): string => {
        const r = redact(pending);
        hits.push(...r.hits);
        const keep = all ? 0 : Math.min(secret.length - 1, r.value.length);
        pending = r.value.slice(r.value.length - keep);
        return r.value.slice(0, r.value.length - keep);
      };
      return { push: (chunk) => { pending += chunk; return take(false); }, flush: () => take(true), hits };
    },
  };
}

function script(turns: ScriptedModelDef['turns']): ModelScript {
  return { format: 1, name: 'contract', clock: { startAt: 0 }, ids: { seed: 1 }, models: { m: { caps: CAPS, turns } } };
}

async function setup(factory: GatewayFactory, env: ContractEnv, turns: ScriptedModelDef['turns']): Promise<GatewayHarness & { request(over?: Partial<ModelRequest>): Promise<ModelRequest> }> {
  const h = await factory(script(turns), { redactor: contractRedactor(), env });
  return {
    ...h,
    request: async (over = {}) => {
      const manifest = await h.journal.blobs.put(new TextEncoder().encode('{}'), 'application/json');
      return {
        model: h.ref('m'), messages: [{ role: 'user', content: [{ type: 'text', text: '你好' }] }],
        meta: { purpose: 'step', scope: {}, actor: { kind: 'user' }, manifest, includes: { instructions: [], messages: [], reports: [], notices: [] } }, ...over,
      };
    },
  };
}

async function drive<T>(env: ContractEnv, p: Promise<T>, stepMs = 50): Promise<T> {
  let settled = false;
  void Promise.allSettled([p]).then(() => { settled = true; }); // It's only for the back-scraping cycle, the result and the error.return p Hand it over.
  for (let i = 0; i < 4_000 && !settled; i += 1) await env.clock.advance(stepMs);
  return p;
}

async function events(journal: Pick<Journal, 'read'>): Promise<EventEnvelope[]> {
  const out: EventEnvelope[] = [];
  for await (const e of journal.read({ afterSeq: 0 })) if (e.type.startsWith('model.') || e.type === 'usage.recorded') out.push(e);
  return out;
}

async function blobText(journal: Pick<Journal, 'blobs'>, ref: BlobRef): Promise<string> {
  const opened = await journal.blobs.open(ref);
  if ('purged' in opened) return '';
  const chunks: Uint8Array[] = [];
  for await (const c of opened) chunks.push(c);
  return new TextDecoder().decode(Buffer.concat(chunks));
}

function offsetsContiguous(list: EventEnvelope[]): boolean {
  const seen = new Map<string, number>();
  for (const e of list) {
    if (e.type !== 'model.output_delta' || typeof e.data !== 'object' || e.data === null || !('offset' in e.data) || !('part' in e.data)) continue;
    const key = `${String(e.corr)}/${String(e.data.part)}`;
    const offset = e.data.offset;
    if (typeof offset !== 'number' || offset < (seen.get(key) ?? 0) || (!seen.has(key) && offset !== 0)) return false;
    seen.set(key, offset + 1);
  }
  return true;
}

export const modelGatewayContract = defineContract<GatewayFactory>({
  name: 'ModelGateway',
  ids: ['E-12', 'I-17', 'I-22'],
  cases: [
    {
      title: '前提检查不成立：不抛错，返回 cancelled、stage prepare、attempts 0，执行记录里没有这次调用的事件（03 第 3.1 节、第 5.3 节第 1 条）',
      async run(factory, env) {
        const h = await setup(factory, env, [{ id: 't1', reply: { text: 'OK' } }]);
        const out = await drive(env, h.gateway.call(await h.request(), { signal: new AbortController().signal, guard: () => ({ reject: '方案已改' }) }));
        assert.deepEqual(out.ok ? null : [out.failure.kind, out.failure.stage, out.failure.attempts], ['cancelled', 'prepare', 0]);
        assert.deepEqual(await events(h.journal), []);
      },
    },
    {
      title: '文字回复：call_started 最先，接着 output_started、片段（偏移从 0 连续）、call_finished、usage.recorded；回复文字与脚本一致',
      async run(factory, env) {
        const text = '今天北京晴，适合出门散步。'.repeat(4);
        const h = await setup(factory, env, [{ id: 't1', reply: { text, usage: { input: 9, output: 20 }, pace: { chunkChars: 6 } } }]);
        const out = await drive(env, h.gateway.call(await h.request(), { signal: new AbortController().signal }));
        assert.ok(out.ok, out.ok ? '' : out.failure.message);
        assert.deepEqual(out.response.message.content, [{ type: 'text', text }]);
        assert.deepEqual([out.response.usage.input, out.response.usage.output, out.response.attempts], [9, 20, 1]);
        const list = await events(h.journal);
        const ts = list.map((e) => e.type);
        assert.deepEqual([ts[0], ts[1], ts.at(-2), ts.at(-1)], ['model.call_started', 'model.output_started', 'model.call_finished', 'usage.recorded']);
        assert.ok(ts.slice(2, -2).length > 0 && ts.slice(2, -2).every((t) => t === 'model.output_delta'));
        assert.ok(offsetsContiguous(list));
        assert.equal(out.response.finishedSeq, list.at(-2)?.seq);
      },
    },
    {
      title: '工具调用：参数分段、空参数都拼成结构化调用，status 为 ok，stopReason 为 tool_calls',
      async run(factory, env) {
        const h = await setup(factory, env, [{ id: 't1', attempts: [{ stream: [{ tool: { name: 'read_file', args: { path: 'a.txt' } }, split: 3 }, { tool: { name: 'list_dir', args: {} } }, { finish: 'tool_calls' }] }] }]);
        const tools = [{ name: 'read_file', description: '读', inputSchema: { type: 'object' } }, { name: 'list_dir', description: '列', inputSchema: { type: 'object' } }];
        const out = await drive(env, h.gateway.call(await h.request({ tools }), { signal: new AbortController().signal }));
        assert.ok(out.ok, out.ok ? '' : out.failure.message);
        assert.equal(out.response.stopReason, 'tool_calls');
        assert.deepEqual(out.response.toolCalls.map((c) => [c.name, c.args, c.status]), [['read_file', { path: 'a.txt' }, 'ok'], ['list_dir', {}, 'ok']]);
      },
    },
    {
      title: '取消：1 秒内以 cancelled 结束，之后不再有这次调用的事件',
      async run(factory, env) {
        const h = await setup(factory, env, [{ id: 't1', attempts: [{ stream: [{ text: '开始' }, { hang: true }] }] }]);
        const ctl = new AbortController();
        const pending = h.gateway.call(await h.request(), { signal: ctl.signal });
        await env.clock.advance(500);
        ctl.abort('stop');
        const out = await drive(env, pending, 10);
        assert.ok(!out.ok);
        assert.equal(out.failure.kind, 'cancelled');
        const list = await events(h.journal);
        assert.equal(list.at(-1)?.type === 'usage.recorded' ? list.at(-2)?.type : list.at(-1)?.type, 'model.call_failed');
        const failedAt = list.findIndex((e) => e.type === 'model.call_failed');
        await env.clock.advance(5_000);
        assert.ok((await events(h.journal)).slice(failedAt + 1).every((e) => e.type === 'usage.recorded'));
      },
    },
    {
      title: '重试：503 之后自动重试，重试是新的 callId，retryOf 指向第一次，中间有 retry_scheduled',
      async run(factory, env) {
        const h = await setup(factory, env, [{ id: 't1', attempts: [{ fail: { status: 503 } }, { stream: [{ text: '好的' }, { finish: 'end' }] }] }]);
        const out = await drive(env, h.gateway.call(await h.request(), { signal: new AbortController().signal }), 250);
        assert.ok(out.ok, out.ok ? '' : out.failure.message);
        assert.equal(out.response.attempts, 2);
        const list = await events(h.journal);
        const started = list.filter((e) => e.type === 'model.call_started').map((e) => e.corr);
        assert.equal(started.length, 2);
        assert.notEqual(started[0], started[1]);
        assert.equal(out.response.callId, started[1]);
        assert.ok(list.some((e) => e.type === 'model.retry_scheduled' && e.corr === started[0]));
        const second = list.find((e) => e.type === 'model.call_started' && e.corr === started[1]);
        assert.ok(second !== undefined && typeof second.data === 'object' && second.data !== null && 'retryOf' in second.data && second.data.retryOf === started[0]);
      },
    },
    {
      title: '不认识的模型：capabilities 为 null，call 在准备阶段失败，不写事件',
      async run(factory, env) {
        const h = await setup(factory, env, [{ id: 't1', reply: { text: 'x' } }]);
        assert.equal(h.gateway.capabilities(h.ref('nope')), null);
        assert.ok(h.gateway.capabilities(h.ref('m')) !== null);
        const out = await h.gateway.call(await h.request({ model: h.ref('nope') }), { signal: new AbortController().signal });
        assert.deepEqual(out.ok ? null : [out.failure.stage, out.failure.attempts], ['prepare', 0]);
        assert.equal((await events(h.journal)).length, 0);
      },
    },
    {
      title: 'I-17：请求和回复里的假密钥不出现在任何事件和大块内容里',
      async run(factory, env) {
        const h = await setup(factory, env, [{ id: 't1', reply: { text: `密钥是 ${SECRET} 收好`, pace: { chunkChars: 5 } } }]);
        const req = await h.request({ messages: [{ role: 'user', content: [{ type: 'text', text: `用这个 ${SECRET}` }] }] });
        const out = await drive(env, h.gateway.call(req, { signal: new AbortController().signal }));
        assert.ok(out.ok);
        const list = await events(h.journal);
        assert.ok(!JSON.stringify(list).includes(SECRET));
        for (const e of list) for (const b of e.blobs ?? []) assert.ok(!(await blobText(h.journal, b)).includes(SECRET), e.type);
      },
    },
  ],
});
