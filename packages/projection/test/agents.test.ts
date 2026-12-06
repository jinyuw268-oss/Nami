// Agent and the rules of procedure (04 Table of seats in section 2.3, section 2.5): on I-04 Based on the tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentId, AssignmentId, EventEnvelope, EventType, JsonValue } from '@product/protocol';
import { createWorldProjection, type WorldState } from '../src/world.js';
import type { Projected } from '../src/projection.js';
import type { AgentState } from '../src/rules/agents.js';
import { event } from './support/events.js';

const ULID = '01ARYZ6S41TSV4RRFFQ69G5F';
const ROOT = `tsk_${ULID}R0`;
const AGENT: AgentId = `agt_${ULID}AG`;
const A1: AssignmentId = `asg_${ULID}A1`;
const W1 = `wai_${ULID}W1`;
const BLOB = { blobId: `blb_${ULID}B1`, size: 3, sha256: '0'.repeat(64) };

type Step = [EventType, JsonValue] | [EventType, JsonValue, { assignmentId?: AssignmentId; agentId?: AgentId }];
function run(steps: readonly Step[]): Projected<WorldState> {
  const projection = createWorldProjection({ checkBasis: true });
  return steps.reduce((state, [type, data, scope], i): Projected<WorldState> => {
    const e: EventEnvelope = event(i + 1, type, data);
    return projection.apply(state, scope === undefined ? e : { ...e, scope });
  }, projection.initial());
}
function agentOf(state: Projected<WorldState>): AgentState {
  const agent = state.agents[AGENT];
  assert.ok(agent, '没有 Agent');
  return agent;
}

const START: Step[] = [
  ['agent.created', {
    agentId: AGENT, name: '检索员', role: { title: '检索', duties: '查资料' }, modelRef: { providerId: 'fake', modelId: 'm' }, avatarRef: 'builtin.a',
    avatarPinned: false, origin: 'adhoc', layers: [], skills: 'all', mcpServers: [], providerId: 'builtin', permissionCeiling: { maxMode: 'workspace_auto', layers: [], apps: 'any', mcpServers: 'any' },
  }],
  ['task.created', {
    taskId: ROOT, parentId: null, title: '查', request: '查', workspace: '/w', team: { source: 'none' }, start: 'solo', leadAgentId: AGENT, maxParallel: 1,
  }],
  ['assignment.created', {
    assignmentId: A1, taskId: ROOT, assigneeAgentId: AGENT, requester: { kind: 'user' }, purpose: 'work', attempt: 1, provider: 'builtin',
    reason: 'initial', modelRef: { providerId: 'fake', modelId: 'm' }, layers: [],
  }],
  ['assignment.started', { assignmentId: A1 }],
];
const wait = (kind: 'subtasks' | 'reply'): Step => ['agent.waiting_started', {
  agentId: AGENT, waitId: W1, on: kind === 'subtasks' ? { kind, taskIds: [ROOT] } : { kind, messageId: `msg_${ULID}M1`, fromAgentId: 'user' },
}, { assignmentId: A1 }];

test('创建、修改、归档：spec 合并修改，依据跟着最近一次', () => {
  const agent = agentOf(run([START[0] as Step, ['agent.updated', { agentId: AGENT, changes: { name: '检索员二' } }], ['agent.archived', { agentId: AGENT }]]));
  assert.equal(agent.spec.value.name, '检索员二');
  assert.equal(agent.spec.value.origin, 'adhoc');
  assert.deepEqual(agent.spec.basis, [2]);
  assert.equal(agent.archived, true);
});

test('委派开工占席位；等下属让出，等到了（satisfied）重新占上', () => {
  const started = agentOf(run(START));
  assert.equal(started.seat.value, A1);
  assert.deepEqual(started.open, [A1]);
  const waiting = agentOf(run([...START, wait('subtasks')]));
  assert.equal(waiting.seat.value, null);
  assert.equal(waiting.waits[W1]?.holdsSeat, false);
  const back = agentOf(run([...START, wait('subtasks'), ['agent.waiting_ended', { agentId: AGENT, waitId: W1, outcome: 'satisfied' }, {}]]));
  assert.equal(back.seat.value, A1);
  assert.deepEqual(back.seat.basis, [6]);
  assert.deepEqual(back.waits, {});
});

test('等回答不让出席位；超时结束不重新占（本来就占着）', () => {
  const agent = agentOf(run([...START, wait('reply'), ['agent.waiting_ended', { agentId: AGENT, waitId: W1, outcome: 'timeout' }, {}]]));
  assert.equal(agent.seat.value, A1);
  assert.deepEqual(agent.seat.basis, [4]);
});

test('中断、根任务暂停让出席位，委派仍未结束；完成时释放并移出 open', () => {
  const interrupted = agentOf(run([...START, ['assignment.interrupted', { assignmentId: A1 }]]));
  assert.equal(interrupted.seat.value, null);
  assert.deepEqual(interrupted.open, [A1]);
  const paused = agentOf(run([...START, ['task.paused', { taskId: ROOT, reason: 'user' }]]));
  assert.equal(paused.seat.value, null);
  const done = agentOf(run([...START, ['assignment.completed', { assignmentId: A1, artifacts: [], via: 'deliver' }]]));
  assert.equal(done.seat.value, null);
  assert.deepEqual(done.open, []);
});

test('记忆的最新版本与累计次数；循环提醒只记 warning', () => {
  const agent = agentOf(run([
    START[0] as Step,
    ['memory.updated', { agentId: AGENT, content: BLOB, by: 'agent', op: 'append', size: 3 }],
    ['memory.reverted', { agentId: AGENT, content: BLOB, by: 'user', size: 3, toSeq: 1 }],
    ['agent.loop_detected', { level: 'warning', rule: 'repeat', count: 3, toolCallIds: [] }, { agentId: AGENT }],
    ['agent.loop_detected', { level: 'stuck', rule: 'repeat', count: 5, toolCallIds: [] }, { agentId: AGENT }],
  ]));
  assert.equal(agent.memoryChangeCount, 2);
  assert.equal(agent.memoryHead.value?.seq, 3);
  assert.deepEqual(agent.lastLoopWarning, { seq: 4, rule: 'repeat' });
});
