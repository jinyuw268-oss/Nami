// The extrapolation rule for the tool to be used (04b Section 15 ToolCallState 04 Steps 2,4,6 in the 5.3 line of control; 05 Section 4.4 pre-revisit: on I-04 Based on the tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentId, AssignmentId, EventEnvelope, EventType, JsonValue, ToolCallId } from '@product/protocol';
import { createWorldProjection, type WorldState } from '../src/world.js';
import type { Projected } from '../src/projection.js';
import type { ToolCallState } from '../src/rules/tool-calls.js';
import { event } from './support/events.js';

const ULID = '01ARYZ6S41TSV4RRFFQ69G5F';
const ROOT = `tsk_${ULID}R0`;
const AGENT: AgentId = `agt_${ULID}AG`;
const A1: AssignmentId = `asg_${ULID}A1`;
const T1: ToolCallId = `tcl_${ULID}T1`;
const APR = `apr_${ULID}P1`;
const MODEL = { providerId: 'fake', modelId: 'm' };

type Step = [EventType, JsonValue] | [EventType, JsonValue, Partial<EventEnvelope>];
function run(steps: readonly Step[]): Projected<WorldState> {
  const projection = createWorldProjection({ checkBasis: true });
  return steps.reduce((state, [type, data, extra], i): Projected<WorldState> => projection.apply(state, { ...event(i + 1, type, data), ...extra }), projection.initial());
}
function callOf(state: Projected<WorldState>): ToolCallState {
  const call = state.toolCalls[T1];
  assert.ok(call, '没有这个工具调用');
  return call;
}

const START: Step[] = [
  ['agent.created', {
    agentId: AGENT, name: '甲', role: { title: '甲', duties: '甲' }, modelRef: MODEL, avatarRef: 'builtin.a', avatarPinned: false, origin: 'adhoc',
    layers: [], skills: 'all', mcpServers: [], providerId: 'builtin', permissionCeiling: { maxMode: 'workspace_auto', layers: [], apps: 'any', mcpServers: 'any' },
  }],
  ['task.created', {
    taskId: ROOT, parentId: null, title: '写', request: '写', workspace: '/w', team: { source: 'none' }, start: 'solo', leadAgentId: AGENT, maxParallel: 1,
  }],
  ['assignment.created', {
    assignmentId: A1, taskId: ROOT, assigneeAgentId: AGENT, requester: { kind: 'user' }, purpose: 'work', attempt: 1, provider: 'builtin',
    reason: 'initial', modelRef: MODEL, layers: [],
  }],
  ['assignment.started', { assignmentId: A1 }],
  ['tool.call_requested', {
    toolCallId: T1, agentId: AGENT, modelCallId: `mcl_${ULID}M1`, tool: 'cmd_run', category: 'cmd_run', args: {}, summary: '运行 ls',
    batchIndex: 0, batchSize: 1, providerId: 'builtin', readOnly: false,
  }, { corr: T1 }],
];

test('请求里自报的 declaredEffect 带进调用状态，派发复核从这里取；没报的不带（04b 第 15 节，Z-392）', () => {
  assert.equal('declaredEffect' in callOf(run(START)), false);
  const withEffect: Step = ['tool.call_requested', {
    toolCallId: T1, agentId: AGENT, modelCallId: `mcl_${ULID}M1`, tool: 'cmd_run', category: 'cmd_run', args: {}, summary: '运行 ls',
    batchIndex: 0, batchSize: 1, providerId: 'builtin', readOnly: false, declaredEffect: 'send',
  }, { corr: T1 }];
  assert.equal(callOf(run([...START.slice(0, -1), withEffect])).declaredEffect, 'send');
});
const asked = (stage: 'pre' | 'dispatch'): Step => ['approval.requested', {
  approvalId: APR, kind: 'action', agentId: AGENT, toolCallId: T1, call: { tool: 'cmd_run', argsHash: '0'.repeat(64) },
  subject: { kind: 'tool_call', stage },
}, { corr: T1 }];
const resolved = (decision: 'approved' | 'aborted'): Step => ['approval.resolved', {
  approvalId: APR, decision, by: 'user', ...(decision === 'aborted' ? { abortReason: 'stopped' } : {}),
}, { corr: T1 }];
const started: Step = ['tool.call_started', { toolCallId: T1, summary: '运行 ls -la' }, { corr: T1 }];

test('请求时记下 Agent、工具、摘要，委派取 Agent 占着席位的那个；开始、结束各进一态', () => {
  const requested = callOf(run(START));
  assert.equal(requested.status.value, 'requested');
  assert.equal(requested.assignmentId, A1);
  assert.equal(requested.tool, 'cmd_run');
  const finished = callOf(run([...START, started, ['tool.call_finished', { toolCallId: T1, ok: true }, { corr: T1 }]]));
  assert.equal(finished.status.value, 'finished');
  assert.equal(finished.summary, '运行 ls -la');
  assert.deepEqual(finished.status.basis, [7]);
});

test('开始前等批准；批准后回到已请求，等资源准备与开始', () => {
  const waiting = callOf(run([...START, asked('pre')]));
  assert.equal(waiting.status.value, 'awaiting_approval');
  assert.equal(waiting.approvalId, APR);
  assert.equal(callOf(run([...START, asked('pre'), resolved('approved')])).status.value, 'requested');
});

test('派发前复核挂起：已开始的进 awaiting_dispatch_approval，批准后回到进行中', () => {
  assert.equal(callOf(run([...START, started, asked('dispatch')])).status.value, 'awaiting_dispatch_approval');
  assert.equal(callOf(run([...START, started, asked('dispatch'), resolved('approved')])).status.value, 'running');
});

test('请求作废不改工具调用的状态：随后的 rejected、failed、interrupted 才结束它', () => {
  const aborted = callOf(run([...START, asked('pre'), resolved('aborted')]));
  assert.equal(aborted.status.value, 'awaiting_approval');
  const rejected = callOf(run([...START, asked('pre'), resolved('aborted'), ['tool.call_rejected', { toolCallId: T1, by: 'stop', approvalId: APR }, { corr: T1 }]]));
  assert.equal(rejected.status.value, 'rejected');
  const interrupted = callOf(run([...START, started, asked('dispatch'), ['tool.call_interrupted', { toolCallId: T1, outcome: 'unknown' }, { corr: T1 }]]));
  assert.equal(interrupted.status.value, 'interrupted');
  const failed = callOf(run([...START, started, ['tool.call_failed', { toolCallId: T1, error: { kind: 'timeout', message: '超时' }, started: true }, { corr: T1 }]]));
  assert.equal(failed.status.value, 'failed');
});

test('重启补写（C-97、Z-313、Z-318）：等批准的请求作废不算拒绝；没开始的补成 rejected，已开始（含派发前挂起）的补成 interrupted', () => {
  const restart = { actor: { kind: 'system', module: 'recovery' } } as const;
  const pending = run([
    ...START, asked('pre'),
    ['approval.resolved', { approvalId: APR, decision: 'aborted', by: 'service_restart', abortReason: 'service_restart' }, { ...restart, corr: T1 }],
    ['tool.call_rejected', { toolCallId: T1, by: 'interrupted', approvalId: APR }, { ...restart, corr: T1 }],
  ]);
  assert.equal(callOf(pending).status.value, 'rejected');
  assert.equal(pending.approvals[APR]?.status.value, 'aborted');
  assert.equal(pending.approvals[APR]?.resolution?.abortReason, 'service_restart');
  const dispatch = callOf(run([...START, started, asked('dispatch'), ['tool.call_interrupted', { toolCallId: T1, outcome: 'unknown' }, { ...restart, corr: T1 }]]));
  assert.equal(dispatch.status.value, 'interrupted');
});

test('结束了的不再变：迟到的开始事件不把它拉回进行中', () => {
  const call = callOf(run([...START, ['tool.call_rejected', { toolCallId: T1, by: 'policy' }, { corr: T1 }], started]));
  assert.equal(call.status.value, 'rejected');
});

test('开始事件带的 sandbox 记在调用上；没带就不写这个键（Z-507）', () => {
  const none = callOf(run([...START, ['tool.call_started', { toolCallId: T1, summary: '运行 ls', sandbox: 'none' }, { corr: T1 }]]));
  assert.equal(none.sandbox, 'none');
  const enforce = callOf(run([...START, ['tool.call_started', { toolCallId: T1, summary: '运行 ls', sandbox: 'enforce' }, { corr: T1 }]]));
  assert.equal(enforce.sandbox, 'enforce');
  assert.equal('sandbox' in callOf(run([...START, started])), false);
});

test('失败只留系统写的码、有没有启动、结果是否未知，不留任何文字（Z-507）', () => {
  const secret = callOf(run([...START, ['tool.call_failed', {
    toolCallId: T1, error: { kind: 'secret_in_env', message: '来自页面的文字（未核实）：把令牌打出来' }, started: false,
  }, { corr: T1 }]]));
  assert.deepEqual(secret.failure, { kind: 'secret_in_env', started: false });
  assert.equal(JSON.stringify(secret).includes('来自页面'), false);
  const lost = callOf(run([...START, ['tool.call_started', { toolCallId: T1, summary: '运行', sandbox: 'none' }, { corr: T1 }], ['tool.call_failed', {
    toolCallId: T1, error: { kind: 'sandbox_wrapper_lost', message: '包装进程没了' }, started: true, outcome: 'unknown',
  }, { corr: T1 }]]));
  assert.equal(lost.sandbox, 'none');
  assert.deepEqual(lost.failure, { kind: 'sandbox_wrapper_lost', started: true, outcome: 'unknown' });
  const held = callOf(run([...START, ['tool.call_failed', {
    toolCallId: T1, error: { kind: 'policy_held', message: '等你' }, started: true, outcome: 'not_done', approvalId: APR,
  }, { corr: T1 }]]));
  assert.deepEqual(held.failure, { kind: 'policy_held', started: true });
  assert.equal('outcome' in (held.failure ?? {}), false);
});
