// "When you're dealing with" is derived from the calculations (07, section 8.1): approval, pending confirmation of the programme, and the question of you is asked at the time of dispatch, before the longest time;
// Reactivate interrupted root missions, and the wrong or stopped tasks are numbered behind. Answered, cancelled, work started, processed, approved, not in there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentId, ApprovalId, MessageId, PlanId, TaskId } from '@product/protocol';
import { createWorldProjection, inboxItems, type ApprovalState, type MessageState, type PlanState, type TaskState, type WorldState } from '../src/index.js';

const LEAD = 'agt_inboxlead00000000000001' as AgentId;
const ROOT = 'tsk_inboxroot00000000000001' as TaskId;
const CHILD = 'tsk_inboxchild0000000000001' as TaskId;
const STOPPED = 'tsk_inboxstopped00000000001' as TaskId;
const PLAN = 'pln_inboxplan00000000000001' as PlanId;
const APR = 'apr_inboxapr000000000000001' as ApprovalId;
const MSG = 'msg_inboxmsg000000000000001' as MessageId;

const track = <T>(value: T, seq: number, since = seq * 1000): { value: T; since: number; basis: number[] } => ({ value, since, basis: [seq] });

function taskOf(taskId: TaskId, seq: number, status: TaskState['status']['value'], paused: 'interrupted' | null = null): TaskState {
  return {
    taskId, parentId: null, rootTaskId: taskId, title: '根', seq, ts: seq * 1000,
    assigneeAgentId: track(LEAD, seq), dependsOn: track([], seq), expectedOutputs: track([], seq),
    status: track(status, seq), openWork: track(null, seq), workCount: 0, returnCount: 0,
    artifacts: track([], seq), blockedBy: track([], seq),
    root: {
      request: '做', workspace: '/w', team: { source: 'none' }, start: 'solo', leadAgentId: LEAD, maxParallel: 1,
      paused: track(paused, seq),
    },
  };
}

function approval(status: ApprovalState['status']['value'], since: number, seq: number): ApprovalState {
  return {
    approvalId: APR, requestedSeq: seq, requestedAt: since,
    status: track(status, seq, since),
    request: {
      approvalId: APR, kind: 'action', subject: { kind: 'tool_call', stage: 'pre' },
      action: { summary: '读', category: 'fs_outside', target: { kind: 'none' }, items: [], facts: [] },
      consequence: { text: '只读', reversible: 'yes' }, rule: 'C-40.3',
      options: { answers: ['approve', 'deny'], scopes: ['once'], objects: [] }, route: 'user', group: 'g',
    },
  };
}

function question(status: MessageState['status']['value'], since: number, seq: number, to: MessageState['to'] = { kind: 'user' }, messageId: MessageId = MSG): MessageState {
  return {
    messageId, from: { kind: 'agent', agentId: LEAD }, to, kind: 'question', route: 'user',
    summary: '问', body: '问什么', seq, ts: since, status: track(status, seq, since),
  };
}

function plan(status: PlanState['status']['value'], since: number, revision: number): PlanState {
  return {
    planId: PLAN, rootTaskId: ROOT, leadAgentId: LEAD,
    latest: track({ revision, items: [], by: { kind: 'user' } }, 1, since),
    confirmedRevision: track<number | null>(null, 1, since),
    status: track(status, 1, since), leadRevisions: 0, taskOf: {},
  };
}

function world(parts: Partial<WorldState>): WorldState {
  return { ...createWorldProjection().initial(), ...parts };
}

test('等你处理：审批、方案、提问按发出时间，最久的在前；中断和出错、停下的任务按序号跟在后面', () => {
  const { root: _dropped, ...failedBase } = taskOf(CHILD, 5, 'failed');
  const failed: TaskState = { ...failedBase, parentId: ROOT, rootTaskId: ROOT };
  const items = inboxItems(world({
    approvals: { [APR]: approval('pending', 3_000, 8) },
    plans: { [PLAN]: plan('awaiting_confirmation', 1_000, 2) },
    messages: { [MSG]: question('pending', 2_000, 4) },
    tasks: {
      [ROOT]: taskOf(ROOT, 4, 'paused', 'interrupted'),
      [STOPPED]: taskOf(STOPPED, 2, 'stopped'),
      [CHILD]: failed,
    },
  }));
  assert.deepEqual(items, [
    { kind: 'plan', planId: PLAN, revision: 2, since: 1_000 },
    { kind: 'question', messageId: MSG, since: 2_000 },
    { kind: 'approval', approvalId: APR, since: 3_000 },
    { kind: 'task', taskId: STOPPED, status: 'stopped' },
    { kind: 'interrupted', rootTaskId: ROOT },
    { kind: 'task', taskId: CHILD, status: 'failed' },
  ]);
});

test('等你处理：已处理的审批、已开工的方案、已回答或不是问你的提问、已取消的任务都不在', () => {
  const items = inboxItems(world({
    approvals: { [APR]: approval('approved', 1_000, 2) },
    plans: { [PLAN]: plan('active', 1_000, 1) },
    messages: {
      [MSG]: question('answered', 1_000, 3),
      msg_inboxother0000000000001: question('pending', 1_000, 4, { kind: 'agent', agentId: LEAD }, 'msg_inboxother0000000000001'),
    },
    tasks: { [ROOT]: taskOf(ROOT, 1, 'cancelled') },
  }));
  assert.deepEqual(items, []);
});

test('等你处理：代审中的审批仍在；空世界是空的', () => {
  assert.deepEqual(inboxItems(world({ approvals: { [APR]: approval('reviewing', 500, 1) } })), [
    { kind: 'approval', approvalId: APR, since: 500 },
  ]);
  assert.deepEqual(inboxItems(world({})), []);
});
