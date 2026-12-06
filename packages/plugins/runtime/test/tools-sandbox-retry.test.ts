import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ToolExecContext, ToolOutcome } from '@product/contracts';
import type { MemoryJournal } from '@product/testkit';
import { AGENT, fakeTool } from './tools-support.js';
import { brief, events, field, rig, tcl, textOf, type Rig } from './tools-rig.js';

/** Write one on first run-off 06 sandbox.denied, command ends with exit code 1; subsequent running (new)toolCallId♪ I'll do it as usual ♪*/
function cmdTool(journal: () => MemoryJournal, runs: ToolExecContext['toolCallId'][]) {
  return fakeTool('cmd_run', {
    category: 'cmd', readOnly: false,
    execute: async (_a, ctx): Promise<ToolOutcome> => {
      runs.push(ctx.toolCallId);
      if (runs.length > 1) return { ok: true, exitCode: 0, content: [{ kind: 'text', text: '完成' }], effectsComplete: true };
      const [denied] = await journal().append([{
        type: 'sandbox.denied', provenance: 'observed', actor: { kind: 'system', module: 'exec' }, scope: { rootTaskId: 'tsk_01JD0000000000000000000001', agentId: AGENT.agentId },
        data: { denialId: 'dny_01JD0000000000000000000001', subject: { kind: 'tool_call', toolCallId: ctx.toolCallId, agentId: AGENT.agentId }, op: 'net', target: 'example.com:443', detectedBy: 'os_report', held: false },
      }]);
      assert.ok(denied !== undefined);
      return { ok: false, exitCode: 1, content: [{ kind: 'text', text: '权限不够' }], effectsComplete: true, sandboxDenied: [denied.seq] };
    },
  });
}

async function setup(): Promise<{ r: Rig; runs: ToolExecContext['toolCallId'][] }> {
  const runs: ToolExecContext['toolCallId'][] = [];
  let journal: MemoryJournal | undefined;
  // sandbox.denied And the creator is exec It's written by a test, so it's not checked in the catalogue.
  const r = await rig([cmdTool(() => { assert.ok(journal !== undefined); return journal; }, runs)], {}, false);
  journal = r.journal;
  return { r, runs };
}

test('被系统沙箱拦下、用户批准后：新开一个带 retryOf 的调用照常走判定到结束，模型只收到一个合并的结果', async () => {
  const { r, runs } = await setup();
  const pending = r.run(['cmd_run']);
  await r.clock.advance(1);
  assert.equal(r.policy.intercepted.length, 1);
  const rec = r.policy.intercepted[0];
  assert.ok(rec?.kind === 'sandbox');
  assert.equal(rec.denial.target, 'example.com:443');
  r.policy.answer('approved');
  const parts = await pending;
  const list = await events(r.journal);
  const retryId = runs[1];
  assert.ok(retryId !== undefined && retryId !== tcl(1));
  assert.deepEqual(brief(list), [
    `tool.call_requested ${tcl(1)}`, `tool.call_started ${tcl(1)}`, 'sandbox.denied ', `tool.call_finished ${tcl(1)}`,
    `tool.call_requested ${retryId}`, `tool.call_started ${retryId}`, `tool.call_finished ${retryId}`,
  ]);
  const retried = list[4];
  assert.equal(field(retried, 'retryOf'), tcl(1));
  assert.equal(field(retried, 'argsHash'), field(list[0], 'argsHash'));
  const judged = r.policy.inputs[1]?.subject;
  assert.ok(judged?.kind === 'tool_call');
  assert.equal(judged.retryOf, tcl(1));
  assert.deepEqual(textOf(parts), ['第一次被系统拦下（联网 example.com:443），用户批准后在沙箱外运行：\n【工具结果开始：cmd_run，来自 fs】\n完成\n【工具结果结束】']);
  assert.deepEqual(r.settled.map((s) => [s.toolCallId, s.status]), [[tcl(1), 'failed'], [retryId, 'ok']]);
});

test('被系统沙箱拦下、用户没有批准：不重跑，结果写明被拦下、用户没有批准', async () => {
  const { r, runs } = await setup();
  const pending = r.run(['cmd_run']);
  await r.clock.advance(1);
  r.policy.answer('denied');
  const parts = await pending;
  assert.equal(runs.length, 1);
  assert.deepEqual(brief(await events(r.journal)).at(-1), `tool.call_finished ${tcl(1)}`);
  assert.deepEqual(textOf(parts), ['被系统拦下（联网 example.com:443），用户没有批准\n【工具结果开始：cmd_run，来自 fs】\n权限不够\n【工具结果结束】']);
});

test('判定直接不允许、没有问用户：写“按规则不允许，没有询问用户”；批准请求作废：写“批准请求已作废”（Z-405）', async () => {
  const deny = await setup();
  deny.r.policy.interceptDecision = 'deny';
  const denied = await deny.r.run(['cmd_run']);
  assert.equal(deny.runs.length, 1);
  assert.match(textOf(denied)[0] ?? '', /^被系统拦下（联网 example\.com:443），按规则不允许，没有询问用户\n/);

  const voided = await setup();
  const pending = voided.r.run(['cmd_run']);
  await voided.r.clock.advance(1);
  voided.r.policy.answer('aborted');
  assert.match(textOf(await pending)[0] ?? '', /^被系统拦下（联网 example\.com:443），批准请求已作废\n/);
  assert.equal(voided.runs.length, 1);
});

test('判定结论是交给用户本人：写“按规则这一步要由用户本人来做，没有在沙箱外运行”，不重跑（Z-431）', async () => {
  const { r, runs } = await setup();
  r.policy.interceptDecision = 'handover';
  const parts = await r.run(['cmd_run']);
  assert.equal(runs.length, 1);
  assert.match(textOf(parts)[0] ?? '', /^被系统拦下（联网 example\.com:443），按规则这一步要由用户本人来做，没有在沙箱外运行\n/);
});

test('拦下以后等批准时本机服务要停：不再等、不重跑，同一批后面的调用也不写，留给下次启动的恢复（Z-496）', { timeout: 10_000 }, async () => {
  const { r, runs } = await setup();
  const stop = new AbortController();
  const pending = r.run(['cmd_run', 'cmd_run'], stop.signal);
  await r.clock.advance(1);
  assert.equal(r.policy.intercepted.length, 1);
  stop.abort('service_stopping');
  await pending;
  assert.deepEqual(runs, [tcl(1)]);
  assert.deepEqual(brief(await events(r.journal)), [
    `tool.call_requested ${tcl(1)}`, `tool.call_requested ${tcl(2)}`, `tool.call_started ${tcl(1)}`, 'sandbox.denied ', `tool.call_finished ${tcl(1)}`,
  ]);
  assert.deepEqual(r.settled.map((s) => [s.toolCallId, s.status, s.by]), [[tcl(1), 'failed', undefined], [tcl(2), 'not_run', undefined]]);
});

test('已有授权匹配上（intercept 直接放行）：不问，直接在沙箱外重跑', async () => {
  const { r, runs } = await setup();
  r.policy.interceptDecision = 'allow';
  await r.run(['cmd_run']);
  assert.equal(runs.length, 2);
});
