// The rules of the calculation of the mandate and assignment (A/AC.254/5/Add.1)04b Section 3.2, 3.3: Use the true type in the core directory, open I-04 Based on the tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AssignmentId, EventEnvelope, EventType, JsonValue } from '@product/protocol';
import { createWorldProjection, type WorldState } from '../src/world.js';
import type { TaskState } from '../src/rules/tasks.js';
import type { AssignmentState } from '../src/rules/assignments.js';
import type { Projected } from '../src/projection.js';
import { event } from './support/events.js';

const ULID = '01ARYZ6S41TSV4RRFFQ69G5F';
const ROOT = `tsk_${ULID}R0`;
const T1 = `tsk_${ULID}T1`;
const T2 = `tsk_${ULID}T2`;
const LEAD = `agt_${ULID}HD`;
const AGENT = `agt_${ULID}AG`;
const asg = (n: number): AssignmentId => `asg_${ULID}A${n}`;
const MODEL = { providerId: 'fake', modelId: 'm' };
const ERROR = { kind: 'gave_up', message: '放弃了' };

function taskOf(state: Projected<WorldState>, taskId: string): TaskState {
  const task = state.tasks[taskId];
  assert.ok(task, `没有任务 ${taskId}`);
  return task;
}
function asgOf(state: Projected<WorldState>, assignmentId: string): AssignmentState {
  const found = state.assignments[assignmentId];
  assert.ok(found, `没有委派 ${assignmentId}`);
  return found;
}

type Step = [EventType, JsonValue] | [EventType, JsonValue, AssignmentId];
function run(steps: readonly Step[]): Projected<WorldState> {
  const projection = createWorldProjection({ checkBasis: true });
  return steps.reduce((state, [type, data, assignmentId], i): Projected<WorldState> => {
    const e: EventEnvelope = event(i + 1, type, data);
    return projection.apply(state, assignmentId === undefined ? e : { ...e, scope: { assignmentId } });
  }, projection.initial());
}

const root = (start = 'solo'): Step => ['task.created', {
  taskId: ROOT, parentId: null, title: '写周报', request: '写周报', workspace: '/w', team: { source: 'none' }, start, leadAgentId: LEAD, maxParallel: 2,
}];
const child = (taskId: string, dependsOn: string[]): Step => ['task.created', {
  taskId, parentId: ROOT, title: taskId, brief: '说明', planId: `pln_${ULID}P1`, planItemId: taskId, revision: 1, assigneeAgentId: AGENT, dependsOn,
  expectedOutputs: [{ key: 'out', name: '产出', kind: 'text' }], layers: [], provider: 'builtin',
}];
const created = (n: number, taskId: string, reason = 'initial'): Step => ['assignment.created', {
  assignmentId: asg(n), taskId, assigneeAgentId: AGENT, requester: { kind: 'user' }, purpose: 'work', attempt: 1, provider: 'builtin',
  reason, modelRef: MODEL, layers: [],
}];

test('solo 根任务：创建即进行中；委派排队、开工、完成，openWork 跟着开合；task.completed 带产出', () => {
  const state = run([
    root(), created(1, ROOT), ['assignment.started', { assignmentId: asg(1) }],
    ['assignment.completed', { assignmentId: asg(1), artifacts: [], via: 'deliver' }],
    ['task.completed', { taskId: ROOT, artifacts: [`art_${ULID}X1`], assignmentId: asg(1) }],
  ]);
  const task = taskOf(state, ROOT);
  assert.equal(task.status.value, 'completed');
  assert.deepEqual(task.status.basis, [5]);
  assert.equal(task.openWork.value, null);
  assert.equal(task.workCount, 1);
  assert.deepEqual(task.artifacts.value, [`art_${ULID}X1`]);
  assert.equal(task.root?.leadAgentId, LEAD);
  const assignment = asgOf(state, asg(1));
  assert.equal(assignment.status.value, 'completed');
  assert.equal(assignment.rootTaskId, ROOT);
});

test('plan_first 根任务创建时是拟方案中', () => {
  assert.equal(taskOf(run([root('plan_first')]), ROOT).status.value, 'planning');
});

test('回传记下交给谁（07 第 6.2 节的“回给”）', () => {
  const state = run([
    root(), created(1, ROOT),
    ['assignment.reported', { assignmentId: asg(1), to: { kind: 'agent', agentId: LEAD }, outcome: 'completed', artifacts: [] }],
  ]);
  assert.deepEqual(asgOf(state, asg(1)).reportedTo, { kind: 'agent', agentId: LEAD });
});

test('改派：intervention.reassigned 把 assigneeAgentId 改成 toAgentId，依据就是这条事件（Z-534）', () => {
  const next = `agt_${ULID}B2`;
  const state = run([
    root(), child(T1, []),
    ['intervention.reassigned', {
      taskId: T1, fromAgentId: AGENT, toAgentId: next, carryOver: 'none', newAgent: false,
    }],
  ]);
  const task = taskOf(state, T1);
  assert.equal(task.assigneeAgentId.value, next);
  assert.deepEqual(task.assigneeAgentId.basis, [3]);
  assert.equal(task.reassignedFrom?.value, AGENT);
  assert.deepEqual(task.reassignedFrom?.basis, [3]);
});

test('子任务：等上游 → 就绪 → 进行中；上游失败时 blockedBy 列出它，依据含上游状态的依据', () => {
  const state = run([
    root(), child(T1, []), child(T2, [T1]), ['task.ready', { taskId: T1 }], created(1, T1),
    ['assignment.started', { assignmentId: asg(1) }],
  ]);
  assert.equal(taskOf(state, T1).status.value, 'running');
  assert.equal(taskOf(state, T2).status.value, 'pending');
  const failed = run([
    root(), child(T1, []), child(T2, [T1]), ['task.ready', { taskId: T1 }], created(1, T1),
    ['assignment.started', { assignmentId: asg(1) }], ['assignment.failed', { assignmentId: asg(1), error: ERROR }],
    ['task.failed', { taskId: T1, assignmentId: asg(1), error: ERROR }],
  ]);
  assert.deepEqual(taskOf(failed, T2).blockedBy.value, [T1]);
  assert.deepEqual(taskOf(failed, T2).blockedBy.basis, [8]);
  assert.equal(asgOf(failed, asg(1)).error?.kind, 'gave_up');
});

test('失败后重试：新委派按依赖回到就绪，开工后进行中，blockedBy 清空', () => {
  const state = run([
    root(), child(T1, []), child(T2, [T1]), ['task.ready', { taskId: T1 }], created(1, T1),
    ['assignment.started', { assignmentId: asg(1) }], ['assignment.failed', { assignmentId: asg(1), error: ERROR }],
    ['task.failed', { taskId: T1, assignmentId: asg(1), error: ERROR }], created(2, T1, 'retry'),
  ]);
  assert.equal(taskOf(state, T1).status.value, 'ready');
  assert.equal(taskOf(state, T1).workCount, 2);
  assert.equal(taskOf(state, T1).openWork.value, asg(2));
  assert.deepEqual(taskOf(state, T2).blockedBy.value, []);
});

test('退回：被退回的回到就绪、returnCount 照事件；依赖它、还没开工的下游退回等上游', () => {
  const state = run([
    root(), child(T1, []), child(T2, [T1]), ['task.ready', { taskId: T1 }], created(1, T1),
    ['assignment.started', { assignmentId: asg(1) }], ['assignment.completed', { assignmentId: asg(1), artifacts: [], via: 'complete' }],
    ['task.completed', { taskId: T1, artifacts: [], assignmentId: asg(1) }], ['task.ready', { taskId: T2 }],
    ['task.reopened', { taskId: T1, byAgentId: AGENT, reason: { modelText: '再改改' }, returnCount: 1 }],
  ]);
  assert.equal(taskOf(state, T1).status.value, 'ready');
  assert.equal(taskOf(state, T1).returnCount, 1);
  assert.equal(taskOf(state, T2).status.value, 'pending');
  assert.deepEqual(taskOf(state, T2).status.basis, [10]);
});

test('根任务暂停：进行中、等待中的委派带暂停标记；继续后各委派拿到席位时清掉', () => {
  const paused = run([
    root(), created(1, ROOT), ['assignment.started', { assignmentId: asg(1) }], ['task.paused', { taskId: ROOT, reason: 'user' }],
  ]);
  assert.equal(taskOf(paused, ROOT).status.value, 'paused');
  assert.equal(taskOf(paused, ROOT).root?.paused.value, 'user');
  assert.equal(asgOf(paused, asg(1)).paused, true);
  const resumed = run([
    root(), created(1, ROOT), ['assignment.started', { assignmentId: asg(1) }], ['task.paused', { taskId: ROOT, reason: 'user' }],
    ['task.resumed', { taskId: ROOT }], ['assignment.resumed', { assignmentId: asg(1), after: 'paused' }],
  ]);
  assert.equal(taskOf(resumed, ROOT).status.value, 'running');
  assert.equal(taskOf(resumed, ROOT).root?.paused.value, null);
  assert.equal(asgOf(resumed, asg(1)).paused, false);
});

test('委派的等待、重启中断与继续；不在图上的转移不改状态', () => {
  const state = run([
    root(), created(1, ROOT), ['assignment.started', { assignmentId: asg(1) }],
    ['agent.waiting_started', { agentId: AGENT, waitId: `wai_${ULID}W1`, on: { kind: 'subtasks', taskIds: [T1] } }, asg(1)],
    ['assignment.interrupted', { assignmentId: asg(1) }],
    ['agent.waiting_ended', { agentId: AGENT, waitId: `wai_${ULID}W1`, outcome: 'interrupted' }, asg(1)],
  ]);
  assert.equal(asgOf(state, asg(1)).status.value, 'interrupted');
  assert.deepEqual(asgOf(state, asg(1)).status.basis, [5]);
  const back = run([
    root(), created(1, ROOT), ['assignment.started', { assignmentId: asg(1) }], ['assignment.interrupted', { assignmentId: asg(1) }],
    ['assignment.resumed', { assignmentId: asg(1), after: 'interrupted' }],
  ]);
  assert.equal(asgOf(back, asg(1)).status.value, 'running');
});

test('ext.* 与目录里没有的类型跳过计数', () => {
  const state = run([root(), ['ext.someone.thing', {}]]);
  assert.equal(state.unknownEventCount, 1);
  assert.equal(state.headSeq, 2);
});
