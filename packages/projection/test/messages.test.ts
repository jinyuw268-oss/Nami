// The rules for calculating messages (in the future)04b Section 7, Section 15 MessageState: Stage 1 Part of the dialogue view, open I-04 Based on the tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventEnvelope, EventType, JsonValue } from '@product/protocol';
import { createWorldProjection, type WorldState } from '../src/world.js';
import type { Projected } from '../src/projection.js';
import type { MessageState } from '../src/rules/messages.js';
import { event } from './support/events.js';

const ULID = '01ARYZ6S41TSV4RRFFQ69G5F';
const AGT = `agt_${ULID}A1`;
const ASG = `asg_${ULID}S1`;
const ASG2 = `asg_${ULID}S2`;
const MSG = `msg_${ULID}M1`;
const ANS = `msg_${ULID}M2`;
const MDL = `mdl_${ULID}C1`;
const MODEL = { providerId: 'fake', modelId: 'm' };

type Step = [EventType, JsonValue] | [EventType, JsonValue, Partial<EventEnvelope>];
function run(steps: readonly Step[]): Projected<WorldState> {
  const projection = createWorldProjection({ checkBasis: true });
  return steps.reduce((state, [type, data, extra], i): Projected<WorldState> => projection.apply(state, { ...event(i + 1, type, data), ...extra }), projection.initial());
}
function messageOf(state: Projected<WorldState>, id = MSG): MessageState {
  const found = state.messages[id];
  assert.ok(found, '没有这条消息');
  return found;
}

const agent = { kind: 'agent', agentId: AGT };
const user = { kind: 'user' };
const askUser: Step = ['message.sent', { messageId: MSG, from: agent, to: user, kind: 'question', summary: '用哪个？', body: '用 A 还是 B？', route: 'user' }, { scope: { assignmentId: ASG } }];
const answer: Step = ['message.sent', { messageId: ANS, from: user, to: agent, kind: 'answer', summary: 'A', body: '用 A', inReplyTo: MSG, route: 'wake' }];

test('message.sent 建一条 pending 的消息，照抄发件、收件、种类、送达方式', () => {
  const message = messageOf(run([askUser]));
  assert.equal(message.status.value, 'pending');
  assert.deepEqual(message.from, agent);
  assert.deepEqual(message.to, user);
  assert.equal(message.kind, 'question');
  assert.equal(message.route, 'user');
  assert.equal(message.inReplyTo, undefined);
  assert.equal(message.seq, 1);
  assert.equal(message.ts, 1_000);
});

test('message.delivered：送进哪次模型调用记在 deliveredIn', () => {
  const message = messageOf(run([
    ['message.sent', { messageId: MSG, from: user, to: agent, kind: 'answer', summary: 'A', body: '用 A', inReplyTo: ANS, route: 'next_call' }],
    ['message.delivered', { messageId: MSG, modelCallId: MDL }],
  ]));
  assert.equal(message.status.value, 'delivered');
  assert.equal(message.deliveredIn, MDL);
  assert.deepEqual(message.status.basis, [2]);
});

test('回答到了，提问变 answered，依据是那条回答', () => {
  const state = run([askUser, answer]);
  assert.equal(messageOf(state).status.value, 'answered');
  assert.deepEqual(messageOf(state).status.basis, [2]);
  assert.equal(messageOf(state, ANS).inReplyTo, MSG);
});

test('问你的提问：提问方的委派先结束了就 voided，依据是那条委派结束事件；别的委派结束不影响', () => {
  for (const end of ['assignment.interrupted', 'assignment.cancelled', 'assignment.failed', 'assignment.completed'] as const) {
    const voided = messageOf(run([askUser, [end, { assignmentId: ASG }]]));
    assert.equal(voided.status.value, 'voided', end);
    assert.deepEqual(voided.status.basis, [2], end);
  }
  assert.equal(messageOf(run([askUser, ['assignment.interrupted', { assignmentId: ASG2 }]])).status.value, 'pending');
});

test('已回答的提问不会再作废；作废以后迟到的回答也不改它', () => {
  assert.equal(messageOf(run([askUser, answer, ['assignment.interrupted', { assignmentId: ASG }]])).status.value, 'answered');
  assert.equal(messageOf(run([askUser, ['assignment.interrupted', { assignmentId: ASG }], answer])).status.value, 'voided');
});

test('提问事件没带委派时，取提问方当时占着的席位', () => {
  const state = run([
    ['agent.created', {
      agentId: AGT, name: '甲', role: { title: '甲', duties: '甲' }, modelRef: MODEL, avatarRef: 'builtin.a', avatarPinned: false, origin: 'adhoc',
      layers: [], skills: 'all', mcpServers: [], providerId: 'builtin', permissionCeiling: { maxMode: 'workspace_auto', layers: [], apps: 'any', mcpServers: 'any' },
    }],
    ['assignment.created', {
      assignmentId: ASG, taskId: `tsk_${ULID}T1`, assigneeAgentId: AGT, requester: { kind: 'user' }, purpose: 'work', attempt: 1, provider: 'builtin',
      reason: 'initial', modelRef: MODEL, layers: [],
    }],
    ['assignment.started', { assignmentId: ASG }],
    ['message.sent', { messageId: MSG, from: agent, to: user, kind: 'question', summary: '用哪个？', body: '用 A 还是 B？', route: 'user' }],
    ['assignment.cancelled', { assignmentId: ASG, reason: 'stopped' }],
  ]);
  assert.equal(messageOf(state).status.value, 'voided');
});

const ROOT = `tsk_${ULID}R0`;
const AGT2 = `agt_${ULID}A2`;
const agent2 = { kind: 'agent', agentId: AGT2 };
const askAgent: Step = ['message.sent', {
  messageId: MSG, from: agent, to: agent2, kind: 'question', summary: '布局', body: '单栏还是双栏？', route: 'next_call', deadline: 1_000 + 900_000,
}, { scope: { assignmentId: ASG, agentId: AGT } }];
const agentAnswer: Step = ['message.sent', {
  messageId: ANS, from: agent2, to: agent, kind: 'answer', summary: '单栏', body: '用单栏', inReplyTo: MSG, route: 'wake',
}];
const heldNotice: Step = ['message.sent', {
  messageId: MSG, from: agent, to: agent2, kind: 'notice', summary: '进度', body: '草稿好了', route: 'held',
}, { scope: { rootTaskId: ROOT, assignmentId: ASG, agentId: AGT } }];
const rootCreated: Step = ['task.created', {
  taskId: ROOT, parentId: null, title: '写页面', request: '写页面', workspace: '/w', team: { source: 'none' },
  start: 'solo', leadAgentId: AGT, maxParallel: 1,
}];

test('问别的 Agent：记下 askedIn；提问方委派结束就 voided（04b §7 / P2-06）', () => {
  const pending = messageOf(run([askAgent]));
  assert.equal(pending.askedIn, ASG);
  assert.equal(pending.status.value, 'pending');
  assert.equal(pending.deadline, 1_000 + 900_000);
  assert.deepEqual(pending.to, agent2);

  const voided = messageOf(run([askAgent, ['assignment.cancelled', { assignmentId: ASG, reason: 'stopped' }]]));
  assert.equal(voided.status.value, 'voided');
  assert.deepEqual(voided.status.basis, [2]);

  const other = messageOf(run([askAgent, ['assignment.cancelled', { assignmentId: ASG2, reason: 'stopped' }]]));
  assert.equal(other.status.value, 'pending');

  const answered = run([askAgent, agentAnswer]);
  assert.equal(messageOf(answered).status.value, 'answered');
  assert.equal(messageOf(answered, ANS).inReplyTo, MSG);
});

test('held 的通知：根任务结束仍 pending 时标 undelivered；依据是那条根任务结束事件（04b §7 / P2-06）', () => {
  const ends: Step[] = [
    ['task.completed', { taskId: ROOT, artifacts: [], assignmentId: ASG }],
    ['task.failed', { taskId: ROOT, error: { kind: 'failed', message: '失败' } }],
    ['task.cancelled', { taskId: ROOT, reason: 'user' }],
    ['task.stopped', { taskId: ROOT, reason: 'user' }],
  ];
  for (const end of ends) {
    const message = messageOf(run([rootCreated, heldNotice, end]));
    assert.equal(message.status.value, 'undelivered', String(end[0]));
    assert.deepEqual(message.status.basis, [3], String(end[0]));
    assert.equal(message.rootTaskId, ROOT, String(end[0]));
  }
});

test('held 的通知：别的根结束不影响；已送达的不再改成 undelivered；子任务结束也不改', () => {
  const otherRoot = `tsk_${ULID}R1`;
  const still = messageOf(run([
    rootCreated,
    ['task.created', {
      taskId: otherRoot, parentId: null, title: '另一件', request: '另一件', workspace: '/w', team: { source: 'none' },
      start: 'solo', leadAgentId: AGT, maxParallel: 1,
    }],
    heldNotice,
    ['task.completed', { taskId: otherRoot, artifacts: [], assignmentId: ASG2 }],
  ]));
  assert.equal(still.status.value, 'pending');

  const delivered = messageOf(run([
    rootCreated, heldNotice,
    ['message.delivered', { messageId: MSG, modelCallId: MDL }],
    ['task.completed', { taskId: ROOT, artifacts: [], assignmentId: ASG }],
  ]));
  assert.equal(delivered.status.value, 'delivered');

  const child = `tsk_${ULID}C1`;
  const childEnd = messageOf(run([
    rootCreated,
    ['task.created', {
      taskId: child, parentId: ROOT, title: '子', brief: '说明', planId: `pln_${ULID}P1`, planItemId: 'a', revision: 1,
      assigneeAgentId: AGT2, dependsOn: [], expectedOutputs: [],
    }],
    heldNotice,
    ['task.completed', { taskId: child, artifacts: [], assignmentId: ASG }],
  ]));
  assert.equal(childEnd.status.value, 'pending');
});
