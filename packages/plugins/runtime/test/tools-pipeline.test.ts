import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ToolOutcome } from '@product/contracts';
import type { SettledCall } from '../src/tools/index.js';
import { AGENT, fakeTool, TOOLSET_CTX } from './tools-support.js';
import { brief, events, field, rig, tcl, textOf } from './tools-rig.js';

test('两个调用都放行：同批登记后逐个开始、结束，结果按序回填，开始的 cause 是判定的序号', async () => {
  const r = await rig([fakeTool('fs_read'), fakeTool('fs_list')]);
  const parts = await r.run(['fs_read', 'fs_list']);
  const list = await events(r.journal);
  assert.deepEqual(brief(list), [
    `tool.call_requested ${tcl(1)}`, `tool.call_requested ${tcl(2)}`,
    `tool.call_started ${tcl(1)}`, `tool.call_finished ${tcl(1)}`, `tool.call_started ${tcl(2)}`, `tool.call_finished ${tcl(2)}`,
  ]);
  assert.equal(list[2]?.cause, 2);
  assert.equal(list[4]?.cause, 4);
  assert.deepEqual(textOf(parts), ['【工具结果开始：fs_read，来自 fs】\n做了 第1个\n【工具结果结束】', '【工具结果开始：fs_list，来自 fs】\n做了 第2个\n【工具结果结束】']);
  assert.deepEqual(r.settled.map((s) => [s.toolCallId, s.status, s.resultText]), [[tcl(1), 'ok', '做了 第1个'], [tcl(2), 'ok', '做了 第2个']]);
  const first = r.policy.inputs[0]?.subject;
  assert.ok(first?.kind === 'tool_call');
  assert.equal(first.providerTrust, 'builtin');
  assert.equal(first.argsHash, field(list[0], 'argsHash'));
});

test('判定拒绝：写 rejected（by policy），同批后面的写 skipped，模型看到判定的说明和固定措辞', async () => {
  const r = await rig([fakeTool('fs_write'), fakeTool('fs_read')]);
  r.policy.decisions.set('fs_write', 'deny');
  const parts = await r.run(['fs_write', 'fs_read']);
  const list = await events(r.journal);
  assert.deepEqual(brief(list).slice(2), [`tool.call_rejected ${tcl(1)}`, `tool.call_rejected ${tcl(2)}`]);
  assert.deepEqual(list.slice(2).map((e) => field(e, 'by')), ['policy', 'skipped']);
  assert.deepEqual(textOf(parts), ['判定：deny', '没有执行：前一个调用没有成功']);
  assert.equal(r.policy.inputs.length, 1);
  // "Always fail" is only a determination of rejection and refusal by the user, and not a jump.
  assert.deepEqual(r.settled.map((s) => s.status), ['rejected', 'not_run']);
});

test('先问：等回答没有期限；批准后开始的 cause 是回答的序号，拒绝写 by user', async () => {
  const r = await rig([fakeTool('fs_write'), fakeTool('fs_read')]);
  r.policy.decisions.set('fs_write', 'ask');
  const pending = r.run(['fs_write']);
  await r.clock.advance(24 * 3600_000);
  assert.deepEqual(brief(await events(r.journal)), [`tool.call_requested ${tcl(1)}`]);
  await r.journal.append([{ type: 'tool.output_delta', provenance: 'observed', actor: { kind: 'agent', agentId: AGENT.agentId }, scope: {}, corr: tcl(9), data: { toolCallId: tcl(9), stream: 'stdout', offset: 0, text: '占一个序号' } }]);
  r.policy.answer('approved');
  await pending;
  const list = await events(r.journal);
  assert.equal(list[2]?.type, 'tool.call_started');
  assert.equal(list[2]?.cause, 2);

  const denied = await rig([fakeTool('fs_write')]);
  denied.policy.decisions.set('fs_write', 'ask');
  const waiting = denied.run(['fs_write']);
  await denied.clock.advance(1);
  denied.policy.answer('denied');
  assert.deepEqual(textOf(await waiting), ['用户拒绝了']);
  const last = (await events(denied.journal)).at(-1);
  assert.deepEqual([last?.type, field(last, 'by'), field(last, 'approvalId')], ['tool.call_rejected', 'user', 'apr_01JD0000000000000000000001']);
});

test('交给用户本人：做完了写 by handover、user_done，不执行工具', async () => {
  let ran = false;
  const r = await rig([fakeTool('fs_write', { execute: async (): Promise<ToolOutcome> => { ran = true; return { ok: true, content: [], effectsComplete: true }; } })]);
  r.policy.decisions.set('fs_write', 'handover');
  const pending = r.run(['fs_write']);
  await r.clock.advance(1);
  r.policy.answer('done');
  assert.deepEqual(textOf(await pending), ['已交给用户本人完成：用户已完成']);
  const last = (await events(r.journal)).at(-1);
  assert.deepEqual([field(last, 'by'), field(last, 'handover')], ['handover', 'user_done']);
  assert.equal(ran, false);
});

test('开始前的前提不成立（已暂停）：写 rejected by paused；已叫停的批次不再判定', async () => {
  const r = await rig([fakeTool('fs_read')], { startGuard: () => ({ reject: 'paused' }) });
  assert.deepEqual(textOf(await r.run(['fs_read'])), ['因暂停未执行']);
  assert.equal(field((await events(r.journal)).at(-1), 'by'), 'paused');
  assert.deepEqual(r.settled.map((s) => s.status), ['not_run']);

  const stopped = await rig([fakeTool('fs_read')]);
  const stop = new AbortController();
  stop.abort('takeover');
  assert.deepEqual(textOf(await stopped.run(['fs_read'], stop.signal)), ['用户接管期间未执行']);
  assert.equal(stopped.policy.inputs.length, 0);
});

test('运行中被停止打断：写 tool.call_failed（cancelled、cause stop），打转计数里算没执行', async () => {
  const r = await rig([fakeTool('fs_write', { interrupt: 'abort', execute: (_a, ctx) => new Promise<ToolOutcome>((resolve) => {
    ctx.signal.addEventListener('abort', () => resolve({ ok: true, content: [], effectsComplete: true }), { once: true });
  }) })]);
  const stop = new AbortController();
  const pending = r.run(['fs_write'], stop.signal);
  await r.clock.advance(1);
  stop.abort('stop');
  await pending;
  const last = (await events(r.journal)).at(-1);
  assert.deepEqual([last?.type, field(last, 'cause'), field(last, 'outcome')], ['tool.call_failed', 'stop', 'not_done']);
  assert.deepEqual(r.settled.map((s) => [s.status, s.resultText]), [['not_run', undefined]]);
});

test('交给循环的 SettledCall：被打断的带 not_done、partial、unknown，被拒的带 by，正常结束的两样都不带（Z-398）', async () => {
  const edit = { op: 'modify', path: '/w/a.txt' } as const;
  const onAbort = (effects: boolean) => (_a: unknown, ctx: { signal: AbortSignal }) => new Promise<ToolOutcome>((resolve) => {
    ctx.signal.addEventListener('abort', () => resolve({ ok: true, content: [], effectsComplete: true, ...(effects ? { effects: [edit] } : {}) }), { once: true });
  });
  const stopDuring = async (tool: ReturnType<typeof fakeTool>): Promise<SettledCall[]> => {
    const r = await rig([tool]);
    const stop = new AbortController();
    const pending = r.run([tool.name], stop.signal);
    await r.clock.advance(1);
    stop.abort('stop');
    await pending;
    return r.settled;
  };
  const partial = await stopDuring(fakeTool('fs_write', { interrupt: 'abort', execute: onAbort(true) }));
  const notDone = await stopDuring(fakeTool('fs_write', { interrupt: 'abort', execute: onAbort(false) }));
  assert.deepEqual([partial[0]?.status, partial[0]?.outcome, notDone[0]?.status, notDone[0]?.outcome], ['not_run', 'partial', 'not_run', 'not_done']);

  const thrown = await rig([fakeTool('fs_read', { execute: () => Promise.reject(new Error('崩了')) })]);
  await thrown.run(['fs_read']);
  assert.deepEqual(thrown.settled.map((s) => [s.status, s.outcome]), [['failed', 'unknown']]);

  const denied = await rig([fakeTool('fs_write'), fakeTool('fs_read')]);
  denied.policy.decisions.set('fs_write', 'deny');
  await denied.run(['fs_write', 'fs_read']);
  assert.deepEqual(denied.settled.map((s) => [s.status, s.by]), [['rejected', 'policy'], ['not_run', 'skipped']]);

  const ok = await rig([fakeTool('fs_read')]);
  await ok.run(['fs_read']);
  assert.ok(ok.settled.every((s) => !('outcome' in s) && !('by' in s)));
});

test('命令留下的残留进程：reaped、leftovers 原样写进结束事件，为 0 或空时不写', async () => {
  const leftovers = [{ pid: 4321, command: 'sleep 100' }];
  const r = await rig([
    fakeTool('cmd_run', { execute: async (): Promise<ToolOutcome> => ({ ok: true, content: [], effectsComplete: true, reaped: 2, leftovers }) }),
    fakeTool('cmd_bad', { execute: async (): Promise<ToolOutcome> => ({ ok: false, content: [], effectsComplete: true, reaped: 0, leftovers: [], error: { kind: 'exit', message: '退出码 1' } }) }),
  ]);
  r.policy.decisions.set('cmd_bad', 'allow');
  await r.run(['cmd_run', 'cmd_bad']);
  const list = await events(r.journal);
  const done = list.find((e) => e.type === 'tool.call_finished');
  assert.deepEqual([field(done, 'reaped'), field(done, 'leftovers')], [2, leftovers]);
  const bad = list.find((e) => e.type === 'tool.call_failed');
  assert.deepEqual([field(bad, 'reaped'), field(bad, 'leftovers')], [undefined, undefined]);
});

test('命令起来以后包装进程没了（sandbox_wrapper_lost）：tool.call_failed 带 started、outcome unknown，改动照执行报的；模型看到“命令可能已经运行，结果未知”（Z-486）', async () => {
  const r = await rig([fakeTool('cmd_run', {
    execute: async (): Promise<ToolOutcome> => ({
      ok: false, content: [{ kind: 'text', text: '包装进程中途没了' }], effectsComplete: false, reaped: 1, error: { kind: 'sandbox_wrapper_lost', message: '包装进程中途没了' },
    }),
  })]);
  const parts = await r.run(['cmd_run']);
  const lost = (await events(r.journal)).find((e) => e.type === 'tool.call_failed');
  assert.deepEqual(
    [field(lost, 'error'), field(lost, 'started'), field(lost, 'outcome'), field(lost, 'effects'), field(lost, 'effectsComplete'), field(lost, 'reaped')],
    [{ kind: 'sandbox_wrapper_lost', message: '包装进程中途没了' }, true, 'unknown', [], false, 1],
  );
  assert.deepEqual(r.settled.map((s) => [s.status, s.outcome]), [['failed', 'unknown']]);
  assert.deepEqual(textOf(parts), ['出错（sandbox_wrapper_lost）：命令可能已经运行，结果未知\n【工具结果开始：cmd_run，来自 fs】\n包装进程中途没了\n【工具结果结束】']);
});

test('被打断的调用在收尾时报了残留进程：reaped、leftovers 写进 tool.call_failed', async () => {
  const leftovers = [{ pid: 4321, command: 'sleep 100' }];
  const r = await rig([fakeTool('cmd_run', { interrupt: 'abort', execute: (_a, ctx) => new Promise<ToolOutcome>((resolve) => {
    ctx.signal.addEventListener('abort', () => resolve({ ok: false, content: [], effectsComplete: true, reaped: 3, leftovers }), { once: true });
  }) })]);
  const stop = new AbortController();
  const pending = r.run(['cmd_run'], stop.signal);
  await r.clock.advance(1);
  stop.abort('stop');
  await pending;
  const last = (await events(r.journal)).at(-1);
  assert.deepEqual([last?.type, field(last, 'outcome'), field(last, 'reaped'), field(last, 'leftovers')], ['tool.call_failed', 'not_done', 3, leftovers]);
});

test('要用电脑的工具由它自己的 acquireComputer 取会话：会话、纪元、租约进执行上下文和 tool.call_started；被打断回 cancelled 写 rejected', async () => {
  const seen: (number | undefined)[] = [];
  const session = { computerSessionId: 'cps_01JD0000000000000000000001', epoch: 7, leaseId: 'lse_01JD0000000000000000000001' } as const;
  const r = await rig([fakeTool('web_open', {
    needsComputer: 'browser', acquireComputer: async () => session,
    execute: async (_a, ctx): Promise<ToolOutcome> => { seen.push(ctx.epoch); return { ok: true, content: [], effectsComplete: true }; },
  })]);
  await r.run(['web_open']);
  const start = (await events(r.journal)).find((e) => e.type === 'tool.call_started');
  assert.deepEqual([field(start, 'computerSessionId'), field(start, 'leaseId')], [session.computerSessionId, session.leaseId]);
  assert.deepEqual(seen, [7]);

  const queued = await rig([fakeTool('desk_click', { needsComputer: 'desktop', acquireComputer: async () => ({ cancelled: true }) })]);
  assert.deepEqual(textOf(await queued.run(['desk_click'])), ['已停止，未执行']);
  assert.equal(field((await events(queued.journal)).at(-1), 'by'), 'stop');
});

test('工具从参数声明的效果原样交给判定', async () => {
  const r = await rig([fakeTool('web_click', { declaredEffect: () => 'submit' })]);
  await r.run(['web_click']);
  const subject = r.policy.inputs[0]?.subject;
  assert.ok(subject?.kind === 'tool_call');
  assert.equal(subject.declaredEffect, 'submit');
});

test('真推算读得到流水线写的事件：调用的 declaredEffect 进 ToolCallState，结束后状态是 finished', async () => {
  const r = await rig([fakeTool('web_click', { declaredEffect: () => 'submit' })]);
  await r.run(['web_click']);
  const call = r.journal.view().toolCalls[tcl(1)];
  assert.deepEqual([call?.declaredEffect, call?.status.value, call?.assignmentId], ['submit', 'finished', TOOLSET_CTX.assignment.assignmentId]);
});

test('要用电脑却拿不到会话：没开始就以 computer_unavailable 失败，后面的跳过', async () => {
  const r = await rig([fakeTool('desk_click', { needsComputer: 'desktop' }), fakeTool('fs_read')]);
  await r.run(['desk_click', 'fs_read']);
  const list = await events(r.journal);
  assert.deepEqual(brief(list).slice(2), [`tool.call_failed ${tcl(1)}`, `tool.call_rejected ${tcl(2)}`]);
  assert.deepEqual([field(list[2], 'started'), (field(list[2], 'error') as { kind: string }).kind], [false, 'computer_unavailable']);
  assert.deepEqual(r.settled.map((s) => s.status), ['failed', 'not_run']);
});

test('运行中的输出过脱敏写成 tool.output_delta；工具报错写 tool.call_failed 并带改动；命中写 secret.leak_blocked', async () => {
  const tool = fakeTool('fs_write', {
    execute: async (_a, ctx): Promise<ToolOutcome> => {
      ctx.emitOutput('stdout', '开始 ');
      ctx.emitOutput('stdout', '令牌 SEKRIT-x1 ');
      ctx.emitOutput('stderr', '警告');
      return { ok: false, content: [{ kind: 'text', text: '写了一半' }], effects: [{ op: 'create', path: '/w/a' }], effectsComplete: true, error: { kind: 'disk_full', message: '磁盘满了' } };
    },
  });
  const r = await rig([tool]);
  const parts = await r.run(['fs_write']);
  const list = await events(r.journal);
  const deltas = list.filter((e) => e.type === 'tool.output_delta').map((e) => [field(e, 'stream'), field(e, 'offset'), field(e, 'text')]);
  assert.deepEqual(deltas, [['stdout', 0, '开始 '], ['stdout', 3, '令牌 [已隐去] '], ['stderr', 0, '警告']]);
  const failedEvent = list.find((e) => e.type === 'tool.call_failed');
  assert.deepEqual([field(failedEvent, 'started'), field(failedEvent, 'effects')], [true, [{ op: 'create', path: '/w/a' }]]);
  assert.equal(field(list.find((e) => e.type === 'secret.leak_blocked'), 'outlet'), 'journal');
  assert.ok(!JSON.stringify(list).includes('SEKRIT'));
  assert.deepEqual(r.settled.map((s) => [s.status, s.resultText]), [['failed', '磁盘满了']]);
  assert.deepEqual(textOf(parts), ['出错（disk_full）：磁盘满了\n【工具结果开始：fs_write，来自 fs】\n写了一半\n【工具结果结束】']);
});
