// The extrapolation of the scheme to the interface (in the case of the 04b Sections 3.1, 3.2, 6.7, 13, 15; 01 Section 7.2. Open I-04.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AssignmentId, EventEnvelope, EventType, JsonValue, Snapshot } from '@product/protocol';
import { handoffFromStillBusy } from '../src/index.js';
import { createWorldProjection, type WorldState } from '../src/world.js';
import type { Projected } from '../src/projection.js';
import { readWorldSnapshot } from '../src/snapshot.js';
import { event } from './support/events.js';

const ULID = '01ARYZ6S41TSV4RRFFQ69G5F';
const ROOT = `tsk_${ULID}R0`;
const CHILD = `tsk_${ULID}T1`;
const CHILD2 = `tsk_${ULID}T2`;
const LEAD = `agt_${ULID}HD`;
const WORKER = `agt_${ULID}AG`;
const PLAN = `pln_${ULID}P1`;
const H1 = `hof_${ULID}H1`;
const H2 = `hof_${ULID}H2`;
const asg = (n: number): AssignmentId => `asg_${ULID}A${n}`;
const BY_LEAD = { actor: { kind: 'agent', agentId: LEAD } } as const;
const BY_USER = { actor: { kind: 'user' } } as const;

type Step = [EventType, JsonValue] | [EventType, JsonValue, Partial<EventEnvelope>];

function run(steps: readonly Step[]): Projected<WorldState> {
  const projection = createWorldProjection({ checkBasis: true });
  return steps.reduce((state, [type, data, extra], i) => projection.apply(state, { ...event(i + 1, type, data), ...extra }), projection.initial());
}

const root = (start = 'plan_first'): Step => ['task.created', {
  taskId: ROOT, parentId: null, title: '写周报', request: '写周报', workspace: '/w', team: { source: 'none' }, start, leadAgentId: LEAD, maxParallel: 2,
}];

const item = { itemId: 'p1', title: '查', brief: '查资料', assignee: { kind: 'existing', agentId: WORKER }, layers: [], dependsOn: [], expectedOutputs: [{ key: 'out', name: '笔记', kind: 'text' }], provider: 'builtin' };
const item2 = { ...item, itemId: 'p2', title: '写', brief: '写周报' };
const proposed: Step = ['plan.proposed', { planId: PLAN, rootTaskId: ROOT, revision: 1, items: [item], rationale: '先查再写' }, BY_LEAD];
const revised = (revision: number, base: number, extra: Record<string, JsonValue> = {}): Step =>
  ['plan.revised', { planId: PLAN, revision, base, changes: [], items: [item, item2], ...extra }, BY_USER];
const confirmed = (revision: number, by: 'user' | 'lead' = 'user'): Step => ['plan.confirmed', { planId: PLAN, revision, by }];
const subtask = (taskId: string, planItemId: string): Step => ['task.created', {
  taskId, parentId: ROOT, title: '查', brief: '查', planId: PLAN, planItemId, revision: 1, assigneeAgentId: WORKER, dependsOn: [],
  expectedOutputs: [{ key: 'out', name: '笔记', kind: 'text' }], layers: [], provider: 'builtin',
}];
const child = subtask(CHILD, 'p1');

test('提出：方案待确认，最新修订记下全份方案项、理由和提出者；负责人取根任务的主管', () => {
  const state = run([root(), proposed]);
  const plan = state.plans[PLAN];
  assert.ok(plan);
  assert.equal(plan.status.value, 'awaiting_confirmation');
  assert.deepEqual(plan.status.basis, [2]);
  assert.equal(plan.confirmedRevision.value, null);
  assert.deepEqual(plan.latest.value, { revision: 1, items: [item], rationale: '先查再写', by: { kind: 'agent', agentId: LEAD } });
  assert.equal(plan.leadAgentId, LEAD);
  assert.equal(plan.rootTaskId, ROOT);
  assert.equal(plan.leadRevisions, 0);
  assert.deepEqual(plan.taskOf, {});
  assert.equal(state.tasks[ROOT]?.status.value, 'planning');
});

test('提出时不认得根任务（或它不是根任务）：不建方案', () => {
  assert.equal(run([proposed]).plans[PLAN], undefined);
  assert.equal(run([root(), child, ['plan.proposed', { planId: PLAN, rootTaskId: CHILD, revision: 1, items: [item], rationale: '先查' }]]).plans[PLAN], undefined);
});

test('修订：最新修订换成改后的全份，理由取 reason，没写就没有；基础号不是最新修订的不改方案（04b 第 4.2 节的前提）', () => {
  const once = run([root(), proposed, revised(2, 1, { reason: '加一项' })]);
  assert.deepEqual(once.plans[PLAN]?.latest.value, { revision: 2, items: [item, item2], rationale: '加一项', by: { kind: 'user' } });
  assert.equal(once.plans[PLAN]?.status.value, 'awaiting_confirmation');
  assert.equal(once.plans[PLAN]?.confirmedRevision.value, null);

  const twice = run([root(), proposed, revised(2, 1, { reason: '加一项' }), revised(3, 2)]);
  assert.deepEqual(twice.plans[PLAN]?.latest.value, { revision: 3, items: [item, item2], by: { kind: 'user' } });

  const stale = run([root(), proposed, revised(2, 1, { reason: '加一项' }), revised(3, 1, { items: [item2] })]);
  assert.equal(stale.plans[PLAN]?.latest.value.revision, 2);
  assert.deepEqual(stale.plans[PLAN]?.latest.basis, [3]);
});

test('确认只能落在最新修订号上：确认旧版不改方案也不动根任务；确认最新版后生效，根任务进入进行中并记下 planId，子任务记进 taskOf', () => {
  const old = run([root(), proposed, revised(2, 1), confirmed(1)]);
  assert.equal(old.plans[PLAN]?.status.value, 'awaiting_confirmation');
  assert.equal(old.plans[PLAN]?.confirmedRevision.value, null);
  assert.equal(old.tasks[ROOT]?.status.value, 'planning');
  assert.equal(old.tasks[ROOT]?.root?.planId, undefined);

  const state = run([root(), proposed, revised(2, 1), confirmed(1), confirmed(2), child]);
  const plan = state.plans[PLAN];
  assert.equal(plan?.status.value, 'active');
  assert.deepEqual(plan?.status.basis, [5]);
  assert.equal(plan?.confirmedRevision.value, 2);
  assert.deepEqual(plan?.confirmedRevision.basis, [5]);
  assert.equal(plan?.leadRevisions, 0);
  assert.deepEqual(plan?.taskOf, { p1: CHILD });
  assert.equal(state.tasks[ROOT]?.status.value, 'running');
  assert.deepEqual(state.tasks[ROOT]?.status.basis, [5]);
  assert.equal(state.tasks[ROOT]?.root?.planId, PLAN);
});

test('开工后的修订随写随生效：主管的（by: lead）记次数，你的不记；根任务状态不变', () => {
  const state = run([
    root(), proposed, confirmed(1),
    revised(2, 1), confirmed(2, 'lead'),
    revised(3, 2), confirmed(3, 'user'),
  ]);
  const plan = state.plans[PLAN];
  assert.equal(plan?.leadRevisions, 1);
  assert.equal(plan?.confirmedRevision.value, 3);
  assert.deepEqual(plan?.confirmedRevision.basis, [7]);
  assert.equal(plan?.status.value, 'active');
  assert.deepEqual(plan?.status.basis, [3]);
  assert.equal(state.tasks[ROOT]?.status.value, 'running');
  assert.deepEqual(state.tasks[ROOT]?.status.basis, [3]);
});

test('方案只在根任务完成或取消时结束；出错、停下等你处理时仍生效，还能修订、重试', () => {
  const base: Step[] = [root(), proposed, confirmed(1)];
  const completed = run([...base, ['task.completed', { taskId: ROOT, artifacts: [], assignmentId: asg(1) }]]);
  assert.equal(completed.plans[PLAN]?.status.value, 'closed');
  assert.deepEqual(completed.plans[PLAN]?.status.basis, [4]);
  const cancelled = run([...base, ['task.cancelled', { taskId: ROOT, reason: 'user' }]]);
  assert.equal(cancelled.plans[PLAN]?.status.value, 'closed');
  assert.deepEqual(cancelled.plans[PLAN]?.status.basis, [4]);
  const failed = run([...base, ['task.failed', { taskId: ROOT, assignmentId: asg(1), error: { kind: 'gave_up', message: '放弃了' } }]]);
  assert.equal(failed.plans[PLAN]?.status.value, 'active');
  const stopped = run([...base, ['task.stopped', { taskId: ROOT, by: 'root' }], revised(2, 1)]);
  assert.equal(stopped.plans[PLAN]?.status.value, 'active');
  assert.equal(stopped.plans[PLAN]?.latest.value.revision, 2);
  const otherRoot = run([...base, child, ['task.completed', { taskId: CHILD, artifacts: [], assignmentId: asg(2) }]]);
  assert.equal(otherRoot.plans[PLAN]?.status.value, 'active');
});

test('放弃待确认的方案：方案作废，拟方案中的根任务取消；作废后不再收修订和确认；生效的方案放弃不了', () => {
  const state = run([root(), proposed, ['plan.discarded', { planId: PLAN, revision: 1 }], revised(2, 1), confirmed(1)]);
  assert.equal(state.plans[PLAN]?.status.value, 'discarded');
  assert.deepEqual(state.plans[PLAN]?.status.basis, [3]);
  assert.equal(state.plans[PLAN]?.latest.value.revision, 1);
  assert.equal(state.plans[PLAN]?.confirmedRevision.value, null);
  assert.equal(state.tasks[ROOT]?.status.value, 'cancelled');
  assert.deepEqual(state.tasks[ROOT]?.status.basis, [3]);

  const active = run([root(), proposed, confirmed(1), ['plan.discarded', { planId: PLAN, revision: 1 }]]);
  assert.equal(active.plans[PLAN]?.status.value, 'active');
  assert.equal(active.tasks[ROOT]?.status.value, 'running');
});

test('拟方案中被重启中断的根任务：确认方案只记下 planId，同一批的 task.resumed 让它进入进行中（04b 第 13 节）', () => {
  const steps: Step[] = [root(), proposed, ['task.paused', { taskId: ROOT, reason: 'interrupted' }], confirmed(1)];
  const confirmedOnly = run(steps);
  assert.equal(confirmedOnly.tasks[ROOT]?.status.value, 'paused');
  assert.equal(confirmedOnly.tasks[ROOT]?.root?.planId, PLAN);
  assert.equal(confirmedOnly.plans[PLAN]?.status.value, 'active');
  const resumed = run([...steps, ['task.resumed', { taskId: ROOT }]]);
  assert.equal(resumed.tasks[ROOT]?.status.value, 'running');
});

test('交接按发生顺序全部留下，同一 handoffId 只记一次；每项是事件数据加序号和时间；快照认得这个列表（Z-524）', () => {
  const first = { handoffId: H1, fromAgentId: WORKER, toAgentId: LEAD, artifacts: [], fromTaskId: CHILD, forTaskId: null, fromStillBusy: false, sameAgent: false };
  const second = { ...first, handoffId: H2, forTaskId: ROOT, fromStillBusy: true };
  const state = run([
    root('solo'), child,
    ['handoff.delivered', first], ['handoff.delivered', second], ['handoff.delivered', { ...first, fromStillBusy: true }],
  ]);
  assert.deepEqual(state.handoffs, [{ ...first, seq: 3, ts: 3_000 }, { ...second, seq: 4, ts: 4_000 }]);
  const snapshot: Snapshot = { atSeq: state.headSeq, projectionVersion: state.projectionVersion, state: structuredClone(state) };
  assert.equal(readWorldSnapshot(snapshot).ok, true);
});

test('fromStillBusy 的重算：交出者别的委派在排队、进行中、在等算还有活；刚完成的这个干活委派、已结束和中断的不算，别人的不算（04b 第 6.7 节）', () => {
  const created = (n: number, taskId: string, assignee = WORKER): Step => ['assignment.created', {
    assignmentId: asg(n), taskId, assigneeAgentId: assignee, requester: { kind: 'user' }, purpose: 'work', attempt: 1, provider: 'builtin',
    reason: 'initial', modelRef: { providerId: 'fake', modelId: 'm' }, layers: [],
  }];
  const waits = (n: number): Step => ['agent.waiting_started', { agentId: WORKER, waitId: `wai_${ULID}W${n}`, on: { kind: 'subtasks', taskIds: [] } }, { scope: { agentId: WORKER, assignmentId: asg(n) } }];
  const working: Step[] = [root('solo'), child, subtask(CHILD2, 'p2'), created(1, CHILD), ['assignment.started', { assignmentId: asg(1) }]];
  const busy = (steps: readonly Step[]): boolean => handoffFromStillBusy(run(steps).assignments, WORKER, CHILD);

  assert.equal(busy(working), false, '只有刚完成的这个还在进行（写入前的状态）');
  assert.equal(busy([...working, created(2, CHILD2)]), true, '别的任务在排队');
  assert.equal(busy([...working, created(2, CHILD2), ['assignment.started', { assignmentId: asg(2) }]]), true, '别的任务在进行');
  assert.equal(busy([...working, created(2, CHILD2), ['assignment.started', { assignmentId: asg(2) }], waits(2)]), true, '别的任务在等');
  assert.equal(busy([...working, created(2, CHILD2), ['assignment.started', { assignmentId: asg(2) }], ['assignment.interrupted', { assignmentId: asg(2) }]]), false, '中断的不算');
  assert.equal(busy([...working, created(2, CHILD2), ['assignment.cancelled', { assignmentId: asg(2), reason: 'stopped' }]]), false, '已取消的不算');
  assert.equal(busy([...working, created(2, CHILD2, LEAD)]), false, '别人的委派不算');
  assert.equal(busy([...working, ['assignment.completed', { assignmentId: asg(1), artifacts: [], via: 'complete' }], created(2, CHILD2)]), true, '推到交接前一条时刚完成的已结束，别的照算');
});
