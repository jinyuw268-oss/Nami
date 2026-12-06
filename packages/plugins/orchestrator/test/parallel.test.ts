// Parallel dependency and relinquishment (in the case of 04b Section 5.1-5.3; 04 Section 2.3; P2-04: No overlap of reliance, with a sequence of reliance; I-07; the supervisor can take the second task after confirming the relinquishment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventEnvelope, EventType, PlanId, PlanItemInput, TaskId } from '@product/protocol';
import { events, MODEL, only, rig, settle, toolStarted, USER, waiting, wrote, type FakeRun, type Rig } from './rig.js';

const MODELS = { plugin: 'builtin.models', version: '0.0.0' } as const;
const allOf = <T extends EventType>(list: readonly EventEnvelope[], type: T): EventEnvelope<T>[] =>
  list.filter((e): e is EventEnvelope<T> => e.type === type);

async function planFirst(r: Rig): Promise<{ taskId: string; lead: string }> {
  await r.orch.begin();
  const lead = r.orch.defaultAgentId();
  assert.ok(lead !== null);
  await r.journal.appendAs(MODELS, [{ type: 'provider.default_model_set', provenance: 'observed', actor: USER, scope: {}, data: { modelRef: MODEL } }]);
  await settle();
  const taskId = r.ids.next('tsk');
  await r.orch.createRootTask({ taskId, request: '并行与依赖', workspace: r.workspace, mode: { kind: 'adhoc' } }, USER);
  await settle();
  return { taskId, lead };
}

function item(itemId: string, extra: Partial<PlanItemInput> = {}): PlanItemInput {
  return {
    itemId, title: itemId, brief: itemId,
    assignee: { kind: 'new', slotKey: `slot-${itemId}`, name: itemId, role: { title: itemId, duties: itemId }, modelRef: MODEL, layers: ['fs'] },
    layers: ['fs'], dependsOn: [],
    expectedOutputs: [{ key: 'out', name: '产出', kind: 'file', origin: 'new', required: true }],
    ...extra,
  };
}

async function proposed(r: Rig, items: PlanItemInput[]): Promise<PlanId> {
  const result = await r.runtime.last().host.proposePlan(items, '拆开做');
  assert.equal(result.ok, true);
  assert.ok(result.yield?.on.kind === 'plan_confirmation');
  await waiting(r, r.runtime.last().job, result.yield.on);
  await settle();
  return result.yield.on.planId;
}

function taskOf(r: Rig, planId: PlanId, itemId: string): TaskId {
  const id = r.journal.view().plans[planId]?.taskOf[itemId];
  assert.ok(id !== undefined, `方案项 ${itemId} 应已落地为任务`);
  return id;
}

function memberOf(r: Rig, taskId: TaskId): FakeRun {
  const run = r.runtime.runs.find((one) => one.job.role === 'member' && one.job.taskId === taskId);
  assert.ok(run !== undefined, `任务 ${taskId} 应有成员干活循环`);
  return run;
}

function interval(list: readonly EventEnvelope[], assignmentId: string): { start: number; end: number } {
  const start = list.find((e) => e.type === 'assignment.started' && e.scope.assignmentId === assignmentId)?.seq;
  const end = list.find((e) => e.type === 'assignment.completed' && e.scope.assignmentId === assignmentId)?.seq;
  assert.ok(start !== undefined && end !== undefined, `委派 ${assignmentId} 应有 started 与 completed`);
  return { start, end };
}

test('[2-3][2-7] 无依赖两项执行区间重叠；有依赖的后于上游完成；每任务只一条 initial', async () => {
  const r = await rig(71, { agent: false });
  await planFirst(r);
  const planId = await proposed(r, [
    item('a'),
    item('b'),
    item('c', { dependsOn: ['a'], title: '依赖 a' }),
  ]);
  await r.orch.confirmPlan(planId, 1, USER);
  await settle();
  const taskA = taskOf(r, planId, 'a');
  const taskB = taskOf(r, planId, 'b');
  const taskC = taskOf(r, planId, 'c');
  const view = r.journal.view();
  assert.equal(view.tasks[taskA]?.status.value, 'running');
  assert.equal(view.tasks[taskB]?.status.value, 'running');
  assert.equal(view.tasks[taskC]?.status.value, 'pending');

  const runA = memberOf(r, taskA);
  const runB = memberOf(r, taskB);
  await wrote(r, runA.job, 'a.txt', 'a');
  await wrote(r, runB.job, 'b.txt', 'b');
  await toolStarted(r, runA.job, 'complete');
  assert.equal((await runA.host.complete([{ key: 'out', kind: 'file', path: 'a.txt' }], 'a 好了')).ok, true);
  await settle();
  await toolStarted(r, runB.job, 'complete');
  assert.equal((await runB.host.complete([{ key: 'out', kind: 'file', path: 'b.txt' }], 'b 好了')).ok, true);
  await settle();

  const runC = memberOf(r, taskC);
  await wrote(r, runC.job, 'c.txt', 'c');
  await toolStarted(r, runC.job, 'complete');
  assert.equal((await runC.host.complete([{ key: 'out', kind: 'file', path: 'c.txt' }], 'c 好了')).ok, true);
  await settle();

  const all = await events(r.journal);
  const workCreated = allOf(all, 'assignment.created').filter((e) => e.data.purpose === 'work' && e.data.reason === 'initial');
  for (const taskId of [taskA, taskB, taskC]) {
    assert.equal(workCreated.filter((e) => e.data.taskId === taskId).length, 1, `任务 ${taskId} 应只有一条 initial 干活委派`);
  }

  const asgA = runA.job.assignmentId;
  const asgB = runB.job.assignmentId;
  const asgC = runC.job.assignmentId;
  const ia = interval(all, asgA);
  const ib = interval(all, asgB);
  const ic = interval(all, asgC);
  assert.ok(ia.start < ib.end && ib.start < ia.end, '无依赖的 a、b 执行区间应重叠');
  assert.ok(ic.start > ia.end, '依赖 a 的 c 应在 a 完成之后才开工');
  runA.end('completed');
  runB.end('completed');
  runC.end('completed');
  await r.orch.shutdown();
});

test('[P2-04][04 §2.3] 等方案确认让出席位后，主管可为第二根任务拟方案并拿席位', async () => {
  const r = await rig(72, { agent: false });
  const { taskId: rootA, lead } = await planFirst(r);
  const planRunA = r.runtime.last();
  assert.equal(planRunA.job.purpose, 'plan');
  const proposedA = await planRunA.host.proposePlan([item('only')], '先等确认');
  assert.equal(proposedA.ok, true);
  assert.ok(proposedA.yield?.on.kind === 'plan_confirmation');
  await waiting(r, planRunA.job, proposedA.yield.on);
  await settle();
  assert.equal(r.journal.view().agents[lead]?.seat.value, null, '等确认应让出席位');

  const rootB = r.ids.next('tsk');
  const head = r.journal.head();
  await r.orch.createRootTask({ taskId: rootB, request: '另一件事', workspace: r.workspace, mode: { kind: 'adhoc' } }, USER);
  await settle();
  const after = await events(r.journal, head + 1);
  const created = only(after, 'assignment.created');
  assert.equal(created.data.purpose, 'plan');
  assert.equal(created.data.assigneeAgentId, lead);
  assert.equal(created.data.taskId, rootB);
  assert.ok(after.some((e) => e.type === 'assignment.started' && e.scope.assignmentId === created.data.assignmentId),
    '第二根任务的拟方案委派应拿到席位');
  assert.equal(r.journal.view().agents[lead]?.seat.value, created.data.assignmentId);
  assert.equal(r.journal.view().assignments[planRunA.job.assignmentId]?.status.value, 'waiting');
  assert.equal(r.journal.view().tasks[rootA]?.status.value, 'planning');
  planRunA.end('interrupted');
  await r.orch.shutdown();
});
