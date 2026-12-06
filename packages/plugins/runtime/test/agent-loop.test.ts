// (iv) Business cycle (04 Sections 3.2 to 3.4, 4.7): one step = one call for a model; eight steps with tools to move and then back to the next call;
// Two text-only reminders, three failed; models failed to call, the number of steps was exhausted, the assignment was terminated.... The end of the assignment was programmed in collaboration and the cycle was only given for the reason.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Tool, ToolOutcome } from '@product/contracts';
import type { ToolCallId } from '@product/protocol';
import { call, events, loopRig, type LoopRig } from './agent-rig.js';
import { AGENT, fakeTool } from './tools-support.js';

test('调一个工具、再调 complete：结果回填进第二次调用，委派完成', async () => {
  const r = loopRig([{ toolCalls: [call('look')] }, { toolCalls: [call('complete', { text: '整理完了' })] }]);
  const done = await r.start().done;
  assert.deepEqual(done, { outcome: 'completed' });
  assert.deepEqual(r.host.calls, ['complete']);
  assert.equal(r.gateway.calls.length, 2);
  const second = r.gateway.calls[1];
  assert.ok(second !== undefined);
  const result = second.messages.flatMap((m) => m.content).find((p) => p.type === 'tool_result');
  assert.ok(result?.type === 'tool_result');
  assert.equal(result.isError, false);
  assert.match(result.content.map((c) => (c.type === 'text' ? c.text : '')).join(''), /做了 a/);
  const types = (await events(r.journal)).map((e) => e.type).filter((t) => t.startsWith('tool.'));
  assert.deepEqual(types, ['tool.call_requested', 'tool.call_started', 'tool.call_finished', 'tool.call_requested', 'tool.call_started', 'tool.call_finished']);
  assert.deepEqual(r.gateway.violations, []);
});

test('只写文字：第 1、2 次下一次调用带“请调用 complete”的提示，第 3 次委派失败（no_completion）', async () => {
  const r = loopRig([{ text: '我看看' }, { text: '还在看' }, { text: '快好了' }]);
  const done = await r.start().done;
  assert.equal(done.outcome, 'failed');
  assert.equal(done.error?.kind, 'no_completion');
  assert.deepEqual(r.gateway.calls.map((c) => c.meta.includes.notices), [[], ['nudge_finish'], ['nudge_finish']]);
  assert.match(JSON.stringify(r.gateway.calls[1]?.messages), /complete/);
});

test('模型调用失败（重试已用尽）：委派失败，kind model，带 modelCallId', async () => {
  const r = loopRig([{ attempts: [{ fail: { status: 401 } }] }]);
  const done = await r.start().done;
  assert.equal(done.outcome, 'failed');
  assert.equal(done.error?.kind, 'model');
  assert.match(done.error?.modelCallId ?? '', /^mdl_/);
});

test('步数到上限：失败（step_limit），不再调用模型', async () => {
  const r = loopRig([{ toolCalls: [call('look', { text: '1' })] }, { toolCalls: [call('look', { text: '2' })] }, { toolCalls: [call('look', { text: '3' })] }], { limits: { maxSteps: 2 } });
  const done = await r.start().done;
  assert.equal(done.error?.kind, 'step_limit');
  assert.equal(r.gateway.calls.length, 2);
});

test('原地打转：同一调用同一结果第 3 次写提醒并在下一次调用里提示，第 5 次判定卡住（stuck）', async () => {
  const same = { toolCalls: [call('look')] };
  const r = loopRig([same, same, same, same, same, same]);
  const done = await r.start().done;
  assert.equal(done.error?.kind, 'stuck');
  const loops = (await events(r.journal)).filter((e) => e.type === 'agent.loop_detected').map((e) => e.data);
  assert.deepEqual(loops.map((d) => [Reflect.get(Object(d), 'level'), Reflect.get(Object(d), 'rule'), Reflect.get(Object(d), 'count')]), [['warning', 'repeat', 3], ['stuck', 'repeat', 5]]);
  assert.equal(r.gateway.calls.length, 5);
  assert.deepEqual(r.gateway.calls[3]?.meta.includes.notices, ['loop_warning']);
});

test('连续两步写同样的文字：写 text_only 提醒', async () => {
  const r = loopRig([{ text: '同一句' }, { text: '同一句' }, { toolCalls: [call('complete')] }]);
  const done = await r.start().done;
  assert.equal(done.outcome, 'completed');
  const loops = (await events(r.journal)).filter((e) => e.type === 'agent.loop_detected').map((e) => Reflect.get(Object(e.data), 'rule'));
  assert.deepEqual(loops, ['text_only']);
});

/** First run write sandbox.denied end of exit code 1; runback outside sandbox (new)toolCallId Done.*/
function deniedOnce(rig: () => LoopRig, runs: ToolCallId[]): Tool {
  return fakeTool('cmd_run', {
    category: 'cmd', readOnly: false,
    execute: async (_a, ctx): Promise<ToolOutcome> => {
      runs.push(ctx.toolCallId);
      if (runs.length > 1) return { ok: true, exitCode: 0, content: [{ kind: 'text', text: '完成' }], effectsComplete: true };
      const [denied] = await rig().journal.append([{
        type: 'sandbox.denied', provenance: 'observed', actor: { kind: 'system', module: 'exec' }, scope: { rootTaskId: 'tsk_01JD0000000000000000000001', agentId: AGENT.agentId },
        data: { denialId: 'dny_01JD0000000000000000000001', subject: { kind: 'tool_call', toolCallId: ctx.toolCallId, agentId: AGENT.agentId }, op: 'net', target: 'example.com:443', detectedBy: 'os_report', held: false },
      }]);
      assert.ok(denied !== undefined);
      return { ok: false, exitCode: 1, content: [{ kind: 'text', text: '权限不够' }], effectsComplete: true, sandboxDenied: [denied.seq] };
    },
  });
}

test('沙箱拦下、放行后重跑成功：回填的成败取重跑那次自己的（04 第 5.6 节）', async () => {
  const runs: ToolCallId[] = [];
  let rig: LoopRig | undefined;
  const r = loopRig([{ toolCalls: [call('cmd_run')] }, { toolCalls: [call('complete')] }], {}, [deniedOnce(() => { assert.ok(rig !== undefined); return rig; }, runs)]);
  rig = r;
  r.policy.interceptDecision = 'allow';
  const done = await r.start().done;
  assert.deepEqual(done, { outcome: 'completed' });
  assert.equal(runs.length, 2);
  const result = r.gateway.calls[1]?.messages.flatMap((m) => m.content).find((p) => p.type === 'tool_result');
  assert.ok(result?.type === 'tool_result');
  assert.equal(result.isError, false);
  assert.match(result.content.map((c) => (c.type === 'text' ? c.text : '')).join(''), /完成/);
});
