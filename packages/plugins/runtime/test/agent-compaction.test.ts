// Over a long time compression is linked to the cycle of doing business (04 Section 3.2 6 3.6, 4.6): 70% of the estimated capacity before call is taken, then the earlier steps are summarized in the same model.
// Write agent.context_compacted Then formally call; the summary fails with a list of facts; no alternative step more than 90% fails;
// The service provider says it's too long to compress again, and the same step is too long to fail.context_overflow).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ModelGateway } from '@product/contracts';
import type { JsonValue } from '@product/protocol';
import type { ScriptedReply } from '@product/testkit';
import { call, events, JOB, loopRig, type LoopRig } from './agent-rig.js';

/** n Each step of looking at a different thing (different results, not triggers a spin); last step reports input token It's used to push 70%.*/
function looks(n: number, lastInput?: number): ScriptedReply[] {
  return Array.from({ length: n }, (_, i) => ({
    toolCalls: [call('look', { text: String(i + 1) })], ...(i === n - 1 && lastInput !== undefined ? { usage: { input: lastInput, output: 10 } } : {}),
  }));
}

async function compacted(r: LoopRig): Promise<Record<string, JsonValue>[]> {
  return (await events(r.journal)).filter((e) => e.type === 'agent.context_compacted').map((e) => Object(e.data));
}

const sent = (r: LoopRig, i: number): string => JSON.stringify(r.gateway.calls[i]?.messages ?? null);

test('估算超过容量 70%：先摘要第 1、2 步、写 agent.context_compacted，下一次正式调用带摘要段、不再带被取代的步', async () => {
  const r = loopRig([...looks(8, 8_000), { text: '看过 1 和 2' }, { toolCalls: [call('complete')] }], {}, undefined, 10_000);
  assert.deepEqual(await r.start().done, { outcome: 'completed' });
  const [d, ...more] = await compacted(r);
  assert.equal(more.length, 0);
  assert.ok(d !== undefined);
  assert.equal(d['method'], 'summary');
  assert.deepEqual(d['replacedSteps'], { from: 1, to: 2 });
  assert.match(String(d['summaryCallId']), /^mdl_/);
  assert.ok(Number(d['tokensBefore']) > 7_000 && Number(d['tokensAfter']) < Number(d['tokensBefore']));
  assert.equal(r.gateway.calls[8]?.meta.purpose, 'summary');
  assert.match(sent(r, 8), /做了 1[^0-9]/);
  const next = sent(r, 9);
  assert.doesNotMatch(next, /做了 [12][^0-9]/);
  assert.match(next, /做了 3[^0-9]/);
  assert.match(next, /【系统记录】/);
  assert.match(next, /【模型摘要（未核实）】/);
  assert.match(next, /看过 1 和 2/);
  assert.deepEqual(r.gateway.violations, []);
});

test('压缩以后用户的指示单独成 instructions 段（4.3），不随被取代的步一起摘要掉', async () => {
  const r = loopRig([...looks(8, 8_000), { text: '看过 1 和 2' }, { toolCalls: [call('complete')] }], {}, undefined, 10_000);
  r.host.world.instructions = { 5: { seq: 5, ts: 0, kind: 'instruction', agentId: JOB.agent.agentId, taskId: JOB.taskId, text: '只看偶数' } };
  assert.deepEqual(await r.start().done, { outcome: 'completed' });
  assert.deepEqual(r.gateway.calls[0]?.meta.includes.instructions, [5]);
  assert.deepEqual(r.gateway.calls[1]?.meta.includes.instructions, []);
  assert.equal(r.gateway.calls[7]?.messages.some((m) => m.label?.kind === 'instructions'), false);
  const segment = r.gateway.calls[9]?.messages.find((m) => m.label?.kind === 'instructions');
  assert.deepEqual(segment?.content.at(-1), { type: 'text', text: '1970-01-01 00:00 UTC\n只看偶数' });
});

test('摘要调用失败：只丢较早的步、只留事实清单（truncate），照常继续', async () => {
  const r = loopRig([...looks(8, 8_000), { attempts: [{ fail: { status: 401 } }] }, { toolCalls: [call('complete')] }], {}, undefined, 10_000);
  assert.deepEqual(await r.start().done, { outcome: 'completed' });
  const [d] = await compacted(r);
  assert.equal(d?.['method'], 'truncate');
  assert.equal(d !== undefined && 'summaryCallId' in d, false);
  const next = sent(r, 9);
  assert.match(next, /【系统记录】/);
  assert.match(next, /look：成功 8，失败 0，被拒 0/);
  assert.doesNotMatch(next, /【模型摘要（未核实）】/);
});

test('没有可取代的步、估算又超过 90%（任务说明本身太大）：不调用模型，委派失败（context_overflow）', async () => {
  const r = loopRig([{ toolCalls: [call('complete')] }], { brief: () => ({ system: '你是整理员。', task: '字'.repeat(10_000) }) }, undefined, 10_000);
  const done = await r.start().done;
  assert.equal(done.outcome, 'failed');
  assert.equal(done.error?.kind, 'context_overflow');
  assert.equal(r.gateway.calls.length, 0);
});

/** The double model is connected to the outer bread layer: at Officially called (in US$)purpose step,,, from 1 count)times The next time, "exhibited" doesn't make the play.*/
function overflowing(at: number, times: number): { model: Pick<ModelGateway, 'call' | 'capabilities'>; bind(r: LoopRig): void } {
  let rig: LoopRig | undefined;
  let steps = 0;
  let left = times;
  const gateway = (): LoopRig['gateway'] => {
    assert.ok(rig !== undefined);
    return rig.gateway;
  };
  return {
    bind: (r) => { rig = r; },
    model: {
      capabilities: (ref) => gateway().capabilities(ref),
      call: async (req, opts) => {
        if (req.meta.purpose === 'step') steps += 1;
        if (req.meta.purpose === 'step' && steps >= at && left > 0) {
          left -= 1;
          return { ok: false, failure: { callId: `mdl_01JD00000000000000000000${String(steps).padStart(2, '0')}`, kind: 'context_overflow', stage: 'stream', message: '超过上下文长度', retryable: false, attempts: 1 } };
        }
        return gateway().call(req, opts);
      },
    },
  };
}

test('服务商说超长：立即压缩一次再来，这一步照常做完', async () => {
  const o = overflowing(9, 1);
  const r = loopRig([...looks(8), { text: '看过 1 和 2' }, { toolCalls: [call('complete')] }], { model: o.model });
  o.bind(r);
  assert.deepEqual(await r.start().done, { outcome: 'completed' });
  const [d] = await compacted(r);
  assert.deepEqual(d?.['replacedSteps'], { from: 1, to: 2 });
  assert.equal(r.gateway.calls.at(-1)?.meta.purpose, 'step');
});

test('同一步压缩后服务商还说超长：委派失败（context_overflow），带那次调用的 modelCallId', async () => {
  const o = overflowing(9, 2);
  const r = loopRig([...looks(8), { text: '看过 1 和 2' }, { toolCalls: [call('complete')] }], { model: o.model });
  o.bind(r);
  const done = await r.start().done;
  assert.equal(done.outcome, 'failed');
  assert.equal(done.error?.kind, 'context_overflow');
  assert.match(done.error?.modelCallId ?? '', /^mdl_/);
  assert.equal((await compacted(r)).length, 1);
});
