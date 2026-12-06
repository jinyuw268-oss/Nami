import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ModelRequest, ProviderStreamEvent } from '@product/contracts';
import { FakeClock } from '../../src/core/index.js';
import { ScriptViolation, ScriptedModel, scriptedTarget, type ModelScript } from '../../src/models/scripted.js';

const SCRIPT: ModelScript = {
  format: 1, name: 'unit', clock: { startAt: 0 }, ids: { seed: 1 },
  models: {
    m: {
      caps: { contextWindow: 8_000, maxOutput: 1_000, tools: true, images: false },
      turns: [
        { id: 'plan', when: { purpose: 'plan' }, expect: [{ systemContains: '主管' }], reply: { text: '方案' } },
        { id: 'step', attempts: [{ fail: { status: 429, retryAfterMs: 10 } }, { stream: [{ text: 'ok' }] }] },
      ],
    },
  },
};

function request(purpose: 'plan' | 'step', agentId: `agt_${string}`, system = '你是主管'): ModelRequest {
  return {
    model: { providerId: 'scripted', modelId: 'm' }, system, messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
    meta: { purpose, scope: { agentId }, actor: { kind: 'agent', agentId }, manifest: { hash: 'a'.repeat(64), size: 2, mime: 'application/json' }, includes: { instructions: [], messages: [], reports: [], notices: [] } },
  };
}

async function collect(model: ScriptedModel, req: ModelRequest, clock: FakeClock): Promise<ProviderStreamEvent[]> {
  const out: ProviderStreamEvent[] = [];
  const run = (async () => {
    for await (const ev of model.stream(req, scriptedTarget(SCRIPT, 'm'), { signal: new AbortController().signal, clock })) out.push(ev);
  })();
  let done = false;
  void Promise.allSettled([run]).then(() => { done = true; }); // The only thing that can be used to stop the cycle of propulsion is the result and error below.await run Hand it over.
  for (let i = 0; i < 200 && !done; i += 1) await clock.advance(50);
  await run;
  return out;
}

test('11 5.2：每个（modelId、Agent）一个游标，按 when 选轮；reply 展开成文字片段加 finish', async () => {
  const clock = new FakeClock(0);
  const model = new ScriptedModel(SCRIPT);
  const a = await collect(model, request('plan', 'agt_01HZX3K8Q9V2M4N6P7R8S9T0VW'), clock);
  assert.deepEqual(a, [{ t: 'text', part: 0, text: '方案' }, { t: 'finish', stopReason: 'end', raw: 'end' }]);
  const b = await collect(model, request('plan', 'agt_01HZX3K8Q9V2M4N6P7R8S9T0VX'), clock);
  assert.equal(b[0]?.t, 'text');
});

test('同一个请求再来一次是重试：不动游标，取下一项 attempts', async () => {
  const clock = new FakeClock(0);
  const model = new ScriptedModel(SCRIPT);
  const req = request('step', 'agt_01HZX3K8Q9V2M4N6P7R8S9T0VW');
  assert.deepEqual(await collect(model, req, clock), [{ t: 'error', info: { kind: 'rate_limit', status: 429, message: 'HTTP 429', retryAfterMs: 10 } }]);
  assert.deepEqual((await collect(model, req, clock)).map((e) => e.t), ['text', 'finish']);
});

test('userContains 认任意一条用户消息，不只认最后一条', async () => {
  const clock = new FakeClock(0);
  const caps = SCRIPT.models['m']?.caps;
  if (caps === undefined) throw new Error('测试脚本里没有模型 m');
  const script: ModelScript = {
    format: 1, name: 'user-contains', clock: { startAt: 0 }, ids: { seed: 1 },
    models: { m: { caps, turns: [{ id: 'hit', when: { userContains: '任务丁' }, reply: { text: '命中' } }] } },
  };
  const model = new ScriptedModel(script);
  const req = request('step', 'agt_01HZX3K8Q9V2M4N6P7R8S9T0VW');
  req.messages.splice(0, 0, { role: 'user', content: [{ type: 'text', text: '任务丁：往数据目录写' }] }, { role: 'assistant', content: [{ type: 'text', text: '收到' }] });
  assert.equal((await collect(model, req, clock))[0]?.t, 'text');
});

test('断言不满足、脚本用完都是 ScriptViolation，并记进 violations', async () => {
  const clock = new FakeClock(0);
  const model = new ScriptedModel(SCRIPT);
  await assert.rejects(collect(model, request('plan', 'agt_01HZX3K8Q9V2M4N6P7R8S9T0VW', '你是检索员'), clock), ScriptViolation);
  const agent = 'agt_01HZX3K8Q9V2M4N6P7R8S9T0VZ';
  await collect(model, request('step', agent), clock);
  await assert.rejects(collect(model, request('step', agent), clock), /用完了/);
  assert.equal(model.violations.length, 2);
});
