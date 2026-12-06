// 暂停、停止（04 第 3.6 节）：暂停取消进行中的模型调用（cancelReason pause）、正在执行的工具让它做完、还没开始的写 by: paused，
// 继续后下一次调用写明“因暂停未执行”；停止取消模型调用（cancelReason stop），正在执行的按工具的打断方式处理。
// 暂停不经管线的 AbortSignal（那会打断正在执行的工具），只经写 tool.call_started 时的前提检查。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ToolOutcome } from '@product/contracts';
import { call, events, JOB, loopRig } from './agent-rig.js';
import { fakeTool } from './tools-support.js';

const slowReply = { text: '想一想', pace: { firstByteMs: 10_000 } };

function gate(): { open(): void; wait: Promise<void> } {
  let open = (): void => undefined;
  const wait = new Promise<void>((resolve) => { open = resolve; });
  return { open, wait };
}

const field = (data: unknown, key: string): unknown => Reflect.get(Object(data), key);

test('停止：进行中的模型调用以 stop 取消，done 是 cancelled，StopOutcome 带被取消的调用', async () => {
  const r = loopRig([slowReply]);
  const run = r.start();
  await r.clock.advance(1);
  r.host.set('cancelled');
  const outcome = await run.stop('stopped');
  assert.deepEqual(await run.done, { outcome: 'cancelled' });
  const failed = (await events(r.journal)).find((e) => e.type === 'model.call_failed');
  assert.equal(field(failed?.data, 'cancelReason'), 'stop');
  assert.equal(outcome.abortedModelCall, field(failed?.data, 'callId'));
  assert.deepEqual(outcome.tools, []);
});

test('停止于本机服务退出：done 是 interrupted', async () => {
  const r = loopRig([slowReply]);
  const run = r.start();
  await r.clock.advance(1);
  await run.stop('service_stopping');
  assert.deepEqual(await run.done, { outcome: 'interrupted' });
});

/** 等审批的停止原来会一直挂着：给个时限，挂住就当场失败，不拖到整套检查的上限。 */
const UNSTUCK = { timeout: 10_000 };

test('关本机服务时有审批挂着：不再等，这条和同一批后面的都不写结束事件，StopOutcome 报 not_started（Z-496）', UNSTUCK, async () => {
  const r = loopRig([{ toolCalls: [call('look'), call('look', { text: 'b' })] }]);
  r.policy.decisions.set('look', 'ask');
  const run = r.start();
  while (r.policy.inputs.length === 0) await r.clock.advance(0);
  const outcome = await run.stop('service_stopping');
  assert.deepEqual(await run.done, { outcome: 'interrupted' });
  assert.deepEqual((await events(r.journal)).map((e) => e.type).filter((t) => t.startsWith('tool.')), ['tool.call_requested', 'tool.call_requested']);
  assert.deepEqual(outcome.tools.map((t) => t.outcome), ['not_started', 'not_started']);
});

test('用户停止时审批没被作废也不卡住：兜底照停止写 tool.call_rejected（by: stop）（Z-496）', UNSTUCK, async () => {
  const r = loopRig([{ toolCalls: [call('look')] }]);
  r.policy.decisions.set('look', 'ask');
  const run = r.start();
  while (r.policy.inputs.length === 0) await r.clock.advance(0);
  r.host.set('cancelled');
  const outcome = await run.stop('stopped');
  assert.deepEqual(await run.done, { outcome: 'cancelled' });
  const rejected = (await events(r.journal)).filter((e) => e.type === 'tool.call_rejected');
  assert.deepEqual(rejected.map((e) => [field(e.data, 'by'), field(e.data, 'approvalId')]), [['stop', 'apr_01JD0000000000000000000001']]);
  assert.deepEqual(outcome.tools.map((t) => t.outcome), ['not_started']);
});

test('暂停：模型调用以 pause 取消，pause() 返回后不再调用；继续后接着做完', async () => {
  const r = loopRig([slowReply, { toolCalls: [call('complete')] }]);
  const run = r.start();
  await r.clock.advance(1);
  await run.pause('user');
  const failed = (await events(r.journal)).find((e) => e.type === 'model.call_failed');
  assert.equal(field(failed?.data, 'cancelReason'), 'pause');
  await r.clock.advance(20_000);
  assert.equal(r.gateway.calls.length, 1);
  run.resume();
  assert.deepEqual(await run.done, { outcome: 'completed' });
});

test('暂停时正在执行的工具做完，同一批还没开始的写 by: paused；继续后下一次调用带 paused_calls', async () => {
  const g = gate();
  let started = false;
  const slow = fakeTool('slow', { execute: async (): Promise<ToolOutcome> => { started = true; await g.wait; return { ok: true, content: [{ kind: 'text', text: '慢的做完了' }], effectsComplete: true }; } });
  const r = loopRig([{ toolCalls: [call('slow'), call('look')] }, { toolCalls: [call('complete')] }], {}, [slow, fakeTool('look')]);
  const run = r.start();
  while (!started) await r.clock.advance(0);
  const paused = run.pause('budget');
  g.open();
  await paused;
  const list = await events(r.journal);
  assert.deepEqual(list.filter((e) => e.type === 'tool.call_finished').length, 1);
  const rejected = list.find((e) => e.type === 'tool.call_rejected');
  assert.equal(field(rejected?.data, 'by'), 'paused');
  run.resume();
  assert.deepEqual(await run.done, { outcome: 'completed' });
  assert.deepEqual(r.gateway.calls[1]?.meta.includes.notices, ['paused_calls']);
});

test('根任务已暂停（推算里的标记）：不调用模型；标记撤了、notify 一下就接着做', async () => {
  const r = loopRig([{ toolCalls: [call('complete')] }]);
  const asg = Object.values(r.host.world.assignments)[0];
  assert.ok(asg !== undefined);
  asg.paused = true;
  const run = r.start();
  await r.clock.advance(1);
  assert.equal(r.gateway.calls.length, 0);
  asg.paused = false;
  run.notify({ kind: 'instruction', seq: 1 });
  assert.deepEqual(await run.done, { outcome: 'completed' });
});

test('停止时正在执行的工具按 abort 打断：tool.call_failed 带 cause stop，StopOutcome 列出它', async () => {
  let started = false;
  const stuck = fakeTool('wait', {
    interrupt: 'abort',
    execute: (_args, ctx): Promise<ToolOutcome> => { started = true; return new Promise((_resolve, reject) => ctx.signal.addEventListener('abort', () => reject(new Error('停了')), { once: true })); },
  });
  const r = loopRig([{ toolCalls: [call('wait')] }], {}, [stuck]);
  const run = r.start();
  while (!started) await r.clock.advance(0);
  r.host.set('cancelled');
  const outcome = await run.stop('stopped');
  const failed = (await events(r.journal)).find((e) => e.type === 'tool.call_failed');
  assert.equal(field(failed?.data, 'cause'), 'stop');
  assert.deepEqual(outcome.tools.map((t) => t.outcome), ['unknown']);
  assert.deepEqual(await run.done, { outcome: 'cancelled' });
});

test('停止打断的工具自己报了结果：StopOutcome 照管线的细分报（没留下作用是 not_done），不再一律 unknown', async () => {
  let started = false;
  const tidy = fakeTool('wait', {
    interrupt: 'abort',
    execute: (_args, ctx): Promise<ToolOutcome> => {
      started = true;
      return new Promise((resolve) => ctx.signal.addEventListener('abort', () => resolve({ ok: true, content: [], effectsComplete: true, effects: [] }), { once: true }));
    },
  });
  const r = loopRig([{ toolCalls: [call('wait')] }], {}, [tidy]);
  const run = r.start();
  while (!started) await r.clock.advance(0);
  r.host.set('cancelled');
  const outcome = await run.stop('stopped');
  assert.deepEqual(outcome.tools.map((t) => t.outcome), ['not_done']);
});

/** 推算里的一条指示。urgent 用赋值放上：循环按序号读它，不从通知参数里取（04 第 4.3 节）。 */
function putInstruction(r: ReturnType<typeof loopRig>, seq: number, urgent: boolean): void {
  const item = { seq, ts: 0, kind: 'instruction' as const, agentId: JOB.agent.agentId, taskId: JOB.taskId, text: urgent ? '马上改' : '等这轮说完' };
  Object.assign(item, { urgent });
  r.host.world.instructions = { ...r.host.world.instructions, [seq]: item };
}

test('立即指示：进行中的模型调用以 urgent_instruction 取消，委派接着做，下一次调用带上这条指示', async () => {
  const r = loopRig([slowReply, { toolCalls: [call('complete')] }]);
  const run = r.start();
  await r.clock.advance(1);
  putInstruction(r, 4, true);
  run.notify({ kind: 'instruction', seq: 4 });
  await r.clock.advance(1);
  const failed = (await events(r.journal)).find((e) => e.type === 'model.call_failed');
  assert.equal(field(failed?.data, 'kind'), 'cancelled');
  assert.equal(field(failed?.data, 'cancelReason'), 'urgent_instruction');
  assert.deepEqual(await run.done, { outcome: 'completed' });
  assert.deepEqual(r.gateway.calls[1]?.meta.includes.instructions, [4]);
  assert.equal((await events(r.journal)).some((e) => e.type === 'tool.call_failed' || e.type === 'tool.call_rejected'), false);
});

test('不是立即的指示不取消进行中的模型调用，等这轮结束再带上', async () => {
  const r = loopRig([slowReply, { toolCalls: [call('complete')] }]);
  const run = r.start();
  await r.clock.advance(1);
  putInstruction(r, 4, false);
  run.notify({ kind: 'instruction', seq: 4 });
  await r.clock.advance(1);
  assert.equal((await events(r.journal)).some((e) => e.type === 'model.call_failed'), false);
  await r.clock.advance(20_000);
  assert.deepEqual(await run.done, { outcome: 'completed' });
  assert.deepEqual(r.gateway.calls[1]?.meta.includes.instructions, [4]);
});

test('立即指示碰到正在执行的工具：这一批做完，不打断、不拦还没开始的，也不取消已经结束的模型调用', async () => {
  const g = gate();
  let started = false;
  const slow = fakeTool('slow', {
    execute: async (): Promise<ToolOutcome> => {
      started = true;
      await g.wait;
      return { ok: true, content: [{ kind: 'text', text: '慢的做完了' }], effectsComplete: true };
    },
  });
  const r = loopRig([{ toolCalls: [call('slow'), call('look')] }, { toolCalls: [call('complete')] }], {}, [slow, fakeTool('look')]);
  const run = r.start();
  while (!started) await r.clock.advance(0);
  putInstruction(r, 4, true);
  run.notify({ kind: 'instruction', seq: 4 });
  g.open();
  assert.deepEqual(await run.done, { outcome: 'completed' });
  const list = await events(r.journal);
  assert.equal(list.filter((e) => e.type === 'tool.call_finished').length, 3);
  assert.equal(list.some((e) => e.type === 'tool.call_failed' || e.type === 'tool.call_rejected' || e.type === 'model.call_failed'), false);
  assert.deepEqual(r.gateway.calls[1]?.meta.includes.instructions, [4]);
});

test('已经停在两步之间（推算里暂停着）或已结束时 pause() 立即返回', async () => {
  const r = loopRig([{ toolCalls: [call('complete')] }]);
  const asg = Object.values(r.host.world.assignments)[0];
  assert.ok(asg !== undefined);
  asg.paused = true;
  const run = r.start();
  await r.clock.advance(1);
  await run.pause('user');
  asg.paused = false;
  run.resume();
  assert.deepEqual(await run.done, { outcome: 'completed' });
  await run.pause('user');
  assert.equal(r.gateway.calls.length, 1);
});
