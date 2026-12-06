// Display activity (01 s 7.3): Each Agent One activity, with basis; Stage 1 Acceptance 1-3 (fault), 1-4 (disconnection does not show work), 1-8 (broken after restart), etc., and so forth.
// It's a good thing.I-04 Based on the examination; the serial number in the assertion is the event number (No.i Article = Serial number i)...and see the provisional places src/display-activity.ts Start.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventEnvelope } from '@product/protocol';
import { deriveDisplay, type AgentDisplay, type ConnectionView, type DisplayActivity } from '../src/display-activity.js';
import { run, A, ASG, ROOT, MODEL, callId, type Step } from './support/usage.js';

const ULID = '01ARYZ6S41TSV4RRFFQ69G5F';
const SCOPE: EventEnvelope['scope'] = { rootTaskId: ROOT, agentId: A, assignmentId: ASG };
const APR = `apr_${ULID}P1`;
const TCL = `tcl_${ULID}T1`;
const WAI = `wai_${ULID}W1`;
const MSG = `msg_${ULID}M1`;
const ART = `art_${ULID}F1`;
const at = (type: Step[0], data: Step[1]): Step => [type, data, { scope: SCOPE }];

const START: Step[] = [
  ['agent.created', {
    agentId: A, name: '助手', role: { title: '助手', duties: '干活' }, modelRef: MODEL, avatarRef: 'builtin.a', avatarPinned: false, origin: 'default', layers: [],
    skills: 'all', mcpServers: [], providerId: 'builtin', permissionCeiling: { maxMode: 'workspace_auto', layers: [], apps: 'any', mcpServers: 'any' },
  }],
  ['task.created', { taskId: ROOT, parentId: null, title: '记', request: '记', workspace: '/w', team: { source: 'none' }, start: 'solo', leadAgentId: A, maxParallel: 1 }],
  ['assignment.created', {
    assignmentId: ASG, taskId: ROOT, assigneeAgentId: A, requester: { kind: 'user' }, purpose: 'work', attempt: 1, provider: 'builtin', reason: 'initial', modelRef: MODEL, layers: [],
  }],
  ['assignment.started', { assignmentId: ASG }],
];
const callStarted = (n: number): Step => at('model.call_started', { callId: callId(n), attempt: 1, purpose: 'step' });
const outputStarted = (n: number): Step => at('model.output_started', { callId: callId(n), latencyMs: 5 });
const callFinished = (n: number): Step => at('model.call_finished', { callId: callId(n) });
const callFailed = (n: number, kind = 'network', willRetry = true): Step => at('model.call_failed', {
  callId: callId(n), stage: 'stream', kind, message: '连接被重置', retryable: true, willRetry,
});
const retryScheduled = (n: number, retryAt: number): Step => at('model.retry_scheduled', { callId: callId(n), attempt: 2, delayMs: 2_000, reason: 'network', retryAt });
const toolRequested: Step = at('tool.call_requested', {
  toolCallId: TCL, agentId: A, modelCallId: callId(1), tool: 'fs_write', category: 'fs_write', args: {}, summary: '写 notes.txt', batchIndex: 0, batchSize: 1, readOnly: false,
});
const toolStarted: Step = at('tool.call_started', { toolCallId: TCL, summary: '写 notes.txt' });
const toolFinished: Step = at('tool.call_finished', { toolCallId: TCL, ok: true });

function show(steps: readonly Step[], now = 1_000_000, connection?: ConnectionView): AgentDisplay {
  const state = run([...START, ...steps]);
  const display = deriveDisplay(state, now, connection).agents[A];
  assert.ok(display, '没有这个 Agent 的显示');
  return display;
}
const kindOf = (display: AgentDisplay): DisplayActivity['kind'] => display.activity.value.kind;

test('空闲：刚创建、委派还没开始，依据是创建它的事件', () => {
  const created = run([START[0] as Step]);
  const display = deriveDisplay(created, 5_000).agents[A];
  assert.deepEqual(display?.activity.value, { kind: 'idle' });
  assert.deepEqual(display?.activity.basis, [1]);
  assert.equal(kindOf(show([], 5_000)), 'working', '委派开工后到第一次模型调用之间是“两步之间”');
});

test('一次模型调用：等模型回复（计时从 call_started 起）→ 输出中（停顿时 flowing 为 false）→ 结束后回到两步之间', () => {
  const waiting = show([callStarted(1)]);
  assert.deepEqual(waiting.activity.value, { kind: 'awaiting_model', callId: callId(1) });
  assert.equal(waiting.timerSince, 5_000);
  assert.deepEqual(waiting.activity.basis, [5]);
  const streaming = show([callStarted(1), outputStarted(1)]);
  assert.deepEqual(streaming.activity.value, { kind: 'streaming', callId: callId(1), flowing: true });
  const stalled = show([callStarted(1), outputStarted(1), at('model.output_stalled', { callId: callId(1), lastDataAt: 1 })]);
  assert.deepEqual(stalled.activity.value, { kind: 'streaming', callId: callId(1), flowing: false });
  assert.deepEqual(stalled.activity.basis, [6, 7], '停顿的依据是开始输出和停顿两条');
  const resumed = show([callStarted(1), outputStarted(1), at('model.output_stalled', { callId: callId(1), lastDataAt: 1 }), at('model.output_resumed', { callId: callId(1) })]);
  assert.equal((resumed.activity.value as { flowing?: boolean }).flowing, true);
  const between = show([callStarted(1), outputStarted(1), callFinished(1)]);
  assert.deepEqual(between.activity.value, { kind: 'working' });
  assert.equal(between.activity.since, 7_000, '两步之间从上一个调用结束算起');
});

test('执行工具：摘要和计时；结束后回到两步之间；模型调用和工具同时在时工具优先', () => {
  const running = show([callStarted(1), callFinished(1), toolRequested, toolStarted]);
  assert.deepEqual(running.activity.value, { kind: 'running_tool', toolCallId: TCL, summary: '写 notes.txt' });
  assert.equal(running.timerSince, 8_000);
  assert.equal(kindOf(show([callStarted(1), callFinished(1), toolRequested, toolStarted, toolFinished])), 'working');
  assert.equal(kindOf(show([callStarted(1), callFinished(1), toolRequested, toolStarted, callStarted(2)])), 'running_tool');
});

test('等待批准：压过执行工具，计时从 approval.requested 起；回答后回到原来的显示', () => {
  const approval: Step = ['approval.requested', { approvalId: APR, kind: 'action', agentId: A, subject: { kind: 'budget' }, route: 'user' }];
  const steps: Step[] = [callStarted(1), callFinished(1), toolRequested, toolStarted, approval];
  const waiting = show(steps);
  assert.deepEqual(waiting.activity.value, { kind: 'awaiting_approval', approvalId: APR });
  assert.equal(waiting.timerSince, 9_000);
  assert.ok(waiting.activity.basis.includes(9));
  assert.equal(kindOf(show([...steps, ['approval.resolved', { approvalId: APR, decision: 'approved', by: 'user' }]])), 'running_tool');
  assert.equal(kindOf(show(steps, 9_000 + 3_600_000)), 'awaiting_approval', '没人回答就一直等：一小时后仍是等待批准');
});

test('等回答：向你提问后显示等待（等谁回复），回答到了回到工作', () => {
  const asked: Step = at('agent.waiting_started', { agentId: A, waitId: WAI, on: { kind: 'reply', messageId: MSG, fromAgentId: 'user' } });
  const waiting = show([callStarted(1), callFinished(1), asked]);
  assert.deepEqual(waiting.activity.value, { kind: 'waiting', on: [{ kind: 'reply', messageId: MSG, fromAgentId: 'user' }] });
  assert.ok(waiting.activity.basis.includes(7));
  const answered = show([callStarted(1), callFinished(1), asked, at('agent.waiting_ended', { agentId: A, waitId: WAI, outcome: 'satisfied' })]);
  assert.equal(kindOf(answered), 'working');
});

test('1-3 断网：第一次失败就是“出错：模型连接中断”，此后到下一次调用开始之前任何一步都不是“工作中”', () => {
  const steps: Step[] = [callStarted(1), outputStarted(1), callFailed(1), retryScheduled(1, 20_000)];
  const failed = show(steps, 10_000);
  assert.deepEqual(failed.activity.value, { kind: 'error', summary: '模型连接中断', failureKind: 'network', retryAt: 20_000 });
  assert.deepEqual(failed.activity.basis, [7, 8], '依据是失败和排重试两条');
  for (let n = 3; n <= steps.length; n++) {
    const kind = kindOf(show(steps.slice(0, n), 10_000));
    assert.equal(kind, 'error', `失败后的第 ${n} 条之后显示 ${kind}`);
  }
  assert.equal(kindOf(show([...steps, callStarted(2)])), 'awaiting_model', '下一次调用开始，离开出错');
});

test('出错的“N 秒后重试”只在到点之前给：时间只看 now', () => {
  const steps: Step[] = [callStarted(1), callFailed(1), retryScheduled(1, 20_000)];
  assert.equal((show(steps, 19_999).activity.value as { retryAt?: number }).retryAt, 20_000);
  assert.equal((show(steps, 20_000).activity.value as { retryAt?: number }).retryAt, undefined);
  const again = deriveDisplay(run([...START, ...steps]), 19_999).agents[A];
  assert.deepEqual(again, deriveDisplay(run([...START, ...steps]), 19_999).agents[A], '同一份记录、同一个 now，两次推出同样的显示');
  assert.equal(again?.activity.value.kind, 'error');
  const abandoned = show([...steps, at('model.retry_abandoned', { callId: callId(1), reason: 'cancelled' })], 10_000);
  assert.equal((abandoned.activity.value as { retryAt?: number }).retryAt, undefined, '放弃重试后去掉倒计时');
  assert.equal(abandoned.activity.value.kind, 'error');
});

test('不再重试：委派失败也是出错，摘要取失败那次调用的；取消类和重启中断的失败不进入出错', () => {
  const gaveUp = show([
    callStarted(1), callFailed(1, 'auth', false),
    at('assignment.failed', { assignmentId: ASG, error: { kind: 'model', message: '模型调用失败', modelCallId: callId(1) } }),
  ]);
  assert.deepEqual(gaveUp.activity.value, { kind: 'error', summary: '密钥无效或没有权限', failureKind: 'auth' });
  assert.deepEqual(gaveUp.activity.basis, [6, 7]);
  const plain = show([at('assignment.failed', { assignmentId: ASG, error: { kind: 'gave_up', message: '放弃了' } })]);
  assert.deepEqual(plain.activity.value, { kind: 'error', summary: '放弃了' });
  assert.equal(kindOf(show([callStarted(1), callFailed(1, 'cancelled', false)])), 'working');
});

test('1-4 断开：在工作的几种一律改成 unreachable，其余照旧；依据不变；回到连接后恢复', () => {
  const lost: ConnectionView = { state: 'disconnected', lastUpdateAt: 99_000 };
  for (const steps of [[], [callStarted(1)], [callStarted(1), outputStarted(1)], [callStarted(1), callFinished(1), toolRequested, toolStarted]]) {
    const live = show(steps);
    const cut = show(steps, 1_000_000, lost);
    assert.deepEqual(cut.activity.value, { kind: 'unreachable' });
    assert.deepEqual(cut.activity.basis, live.activity.basis);
    assert.equal(cut.timerSince, undefined);
  }
  const approval: Step = ['approval.requested', { approvalId: APR, kind: 'action', agentId: A, subject: { kind: 'budget' }, route: 'user' }];
  assert.equal(kindOf(show([approval], 1_000_000, lost)), 'awaiting_approval');
  assert.equal(kindOf(show([callStarted(1), callFailed(1)], 1_000_000, lost)), 'error');
  const state = run([...START, callStarted(1)]);
  assert.deepEqual(deriveDisplay(state, 1, lost).connection, lost);
  assert.deepEqual(deriveDisplay(state, 1).connection, { state: 'connected' });
  assert.equal(kindOf(show([callStarted(1)], 1_000_000, { state: 'connected' })), 'awaiting_model');
});

test('1-8 重启：重启前在进行的工作显示等你决定（已中断），不是出错也不是在工作；继续后恢复', () => {
  const restart: Step[] = [
    callStarted(1),
    at('model.call_failed', { callId: callId(1), stage: 'stream', kind: 'interrupted', message: '重启', retryable: false, willRetry: false }),
    at('assignment.interrupted', { assignmentId: ASG }),
    ['task.paused', { taskId: ROOT, reason: 'interrupted' }],
  ];
  const interrupted = show(restart);
  assert.deepEqual(interrupted.activity.value, { kind: 'waiting', on: [{ kind: 'user_decision', reason: 'interrupted' }] });
  assert.ok(interrupted.activity.basis.includes(7));
  for (let n = 1; n <= restart.length; n++) {
    const kind = kindOf(show(restart.slice(0, n)));
    if (n >= 3) assert.ok(kind === 'waiting', `中断之后是 ${kind}`);
  }
  const resumed = show([...restart, ['task.resumed', { taskId: ROOT }], at('assignment.resumed', { assignmentId: ASG, after: 'interrupted' })]);
  assert.equal(kindOf(resumed), 'working');
});

test('你暂停了任务：进行中的 Agent 显示等你决定（paused）；预算到上限显示 budget', () => {
  const paused = show([callStarted(1), ['task.paused', { taskId: ROOT, reason: 'user' }]]);
  assert.deepEqual(paused.activity.value, { kind: 'waiting', on: [{ kind: 'user_decision', reason: 'paused' }] });
  assert.deepEqual(show([['task.paused', { taskId: ROOT, reason: 'budget' }]]).activity.value, { kind: 'waiting', on: [{ kind: 'user_decision', reason: 'budget' }] });
});

test('完成：刚完成显示产出，根任务结束后回到空闲；外部提供者的委派显示 outsourced', () => {
  const done: Step[] = [at('assignment.completed', { assignmentId: ASG, artifacts: [ART], via: 'complete' })];
  assert.deepEqual(show(done).activity.value, { kind: 'done', artifacts: [] });
  const finished = show([...done, at('task.completed', { taskId: ROOT, artifacts: [ART], assignmentId: ASG })]);
  assert.deepEqual(finished.activity.value, { kind: 'idle' });
  const outsourced = run([
    ...START.slice(0, 2),
    ['assignment.created', {
      assignmentId: ASG, taskId: ROOT, assigneeAgentId: A, requester: { kind: 'user' }, purpose: 'work', attempt: 1, provider: 'acme/coder', reason: 'initial', modelRef: MODEL, layers: [],
    }],
    ['assignment.started', { assignmentId: ASG }],
  ]);
  assert.deepEqual(deriveDisplay(outsourced, 1).agents[A]?.activity.value, { kind: 'outsourced', assignmentId: ASG, providerId: 'acme/coder' });
});

test('“完全放开”标识跟着档位；每个 Agent 都有显示，依据非空且都不晚于推到的序号', () => {
  const state = run([...START, callStarted(1), ['policy.mode_changed', { from: 'workspace_auto', to: 'full_access' }]]);
  const display = deriveDisplay(state, 1);
  assert.equal(display.banners.fullAccess.value, true);
  assert.deepEqual(display.banners.fullAccess.basis, [6]);
  for (const agent of Object.values(display.agents)) {
    assert.ok(agent.activity.basis.length > 0);
    assert.ok(agent.activity.basis.every((seq) => seq >= 1 && seq <= state.headSeq));
  }
  assert.equal(deriveDisplay(run([...START]), 1).banners.fullAccess.value, false);
});
