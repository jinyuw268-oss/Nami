// Reliance on Readiness and Non-Repeative Delivery (Landing)04b Section 5.1, 5.3; P2-04: Upstream completion followed by downstream deployment; two upstream missions completed only once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventEnvelope, EventType, PlanId, PlanItemInput, TaskId } from '@product/protocol';
import { Ctx } from '../src/core.js';
import { dispatchReady } from '../src/dispatch.js';
import { OrchestratorFailure } from '../src/errors.js';
import { events, MODEL, only, rig, settle, USER, waiting, type Rig } from './rig.js';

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

async function finishUpstream(r: Rig, taskId: TaskId): Promise<void> {
  const task = r.journal.view().tasks[taskId];
  assert.ok(task !== undefined);
  const assignmentId = task.openWork.value;
  assert.ok(assignmentId !== null, `任务 ${taskId} 应有进行中的干活委派`);
  const asg = r.journal.view().assignments[assignmentId];
  assert.ok(asg !== undefined);
  await r.journal.append([{
    type: 'task.completed', provenance: 'observed', actor: { kind: 'system', module: 'orchestrator' },
    scope: { rootTaskId: asg.rootTaskId, taskId, agentId: asg.assigneeAgentId, assignmentId },
    data: { taskId, artifacts: [], assignmentId },
  }]);
}

test('[P2-04] 有依赖的下游：上游完成后才 task.ready 并派出；无依赖的两项都能开工', async () => {
  const r = await rig(61, { agent: false });
  const { lead } = await planFirst(r);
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
  assert.equal(view.tasks[taskC]?.openWork.value, null);

  const head = r.journal.head();
  await finishUpstream(r, taskA);
  await settle();
  const after = await events(r.journal, head + 1);
  assert.equal(only(after, 'task.ready').data.taskId, taskC);
  const created = only(after, 'assignment.created');
  assert.equal(created.data.taskId, taskC);
  assert.equal(created.data.purpose, 'work');
  assert.equal(created.data.reason, 'initial');
  assert.deepEqual(created.data.requester, { kind: 'agent', agentId: lead });
  assert.equal(r.journal.view().tasks[taskC]?.status.value, 'running');
  await r.orch.shutdown();
});

test('[P2-04][I-07] 两个上游同时完成：下游只派出一次（MemoryJournal.hold）', { timeout: 5000 }, async () => {
  const r = await rig(67, { agent: false });
  await planFirst(r);
  const planId = await proposed(r, [
    item('a'),
    item('b'),
    item('c', { dependsOn: ['a', 'b'], title: '等 a 和 b' }),
  ]);
  await r.orch.confirmPlan(planId, 1, USER);
  await settle();
  const taskA = taskOf(r, planId, 'a');
  const taskB = taskOf(r, planId, 'b');
  const taskC = taskOf(r, planId, 'c');

  const reached = r.journal.hold((draft) => draft.type === 'assignment.created' && draft.data !== undefined
    && (draft.data as { taskId?: string }).taskId === taskC);
  await Promise.all([finishUpstream(r, taskA), finishUpstream(r, taskB)]);
  await reached;
  assert.equal(
    allOf(await events(r.journal), 'assignment.created').filter((e) => e.data.taskId === taskC).length,
    0,
    '卡住期间下游还不应提交派出',
  );
  // (a) A further round of dispatch during the stabbing: simulation of another upstream completion path to be written simultaneously; release The guards only let one criticism.
  const raced = dispatchReady(new Ctx({
    journal: r.journal, clock: r.clock, ids: r.ids, providers: () => ({ builtin: r.runtime }),
  }));
  await settle();
  r.journal.release();
  try {
    await raced;
  } catch (error) {
    // Intended failure: the other route has been sent, written in the guards rejecting the batch.
    if (!(error instanceof OrchestratorFailure)) throw error;
  }
  await settle();
  const created = allOf(await events(r.journal), 'assignment.created').filter((e) => e.data.taskId === taskC);
  assert.equal(created.length, 1, '两个上游同时完成也只派一次');
  assert.equal(r.journal.view().tasks[taskC]?.workCount, 1);
  await r.orch.shutdown();
});
