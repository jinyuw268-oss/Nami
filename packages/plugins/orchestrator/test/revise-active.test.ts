// After work.lead Revision (%2)04b Section 4.3; P2-03 Slice E: Coordinated reassignments host.revisePlan Same number plan.revised + plan.confirmed (by: lead) and add new items to the ground.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventEnvelope, EventType, PlanId, PlanItemInput } from '@product/protocol';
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
  await r.orch.createRootTask({ taskId, request: '写一个小页面并加检查', workspace: r.workspace, mode: { kind: 'adhoc' } }, USER);
  await settle();
  return { taskId, lead };
}

function item(itemId: string, extra: Partial<PlanItemInput> = {}): PlanItemInput {
  return {
    itemId, title: '写页面', brief: '做一个小页面',
    assignee: { kind: 'new', slotKey: `slot-${itemId}`, name: '实现', role: { title: '实现', duties: '写代码' }, modelRef: MODEL, layers: ['fs'] },
    layers: ['fs'], dependsOn: [],
    expectedOutputs: [{ key: 'page', name: '页面', kind: 'file', origin: 'new', required: true }],
    ...extra,
  };
}

async function confirmed(r: Rig): Promise<PlanId> {
  const result = await r.runtime.last().host.proposePlan([item('i1')], '先写页面');
  assert.equal(result.ok, true);
  assert.ok(result.yield?.on.kind === 'plan_confirmation');
  await waiting(r, r.runtime.last().job, result.yield.on);
  await settle();
  const planId = result.yield.on.planId;
  await r.orch.confirmPlan(planId, 1, USER);
  await settle();
  return planId;
}

test('开工后 lead revisePlan：新增一项同批生效，by=lead，子任务落地', async () => {
  const r = await rig(61, { agent: false });
  const { taskId, lead } = await planFirst(r);
  const planId = await confirmed(r);
  const leadRun = r.runtime.runs.find((run) => run.job.role === 'lead' && run.job.purpose === 'work' && run.job.taskId === taskId);
  assert.ok(leadRun !== undefined, '确认后应有主管统筹委派');

  const head = r.journal.head();
  const result = await leadRun.host.revisePlan([
    { op: 'add', item: item('i2', { title: '写检查', dependsOn: ['i1'], expectedOutputs: [{ key: 'check', name: '检查', kind: 'file', origin: 'new', required: true }] }) },
  ], '补一项检查');
  assert.equal(result.ok, true, result.text);
  await settle();

  const written = await events(r.journal, head + 1);
  const revised = only(written, 'plan.revised');
  assert.equal(revised.data.planId, planId);
  assert.equal(revised.data.revision, 2);
  assert.equal(revised.data.base, 1);
  assert.equal(revised.data.items.length, 2);
  assert.equal(revised.actor.kind, 'agent');
  if (revised.actor.kind === 'agent') assert.equal(revised.actor.agentId, lead);

  const confirmedEvt = only(written, 'plan.confirmed');
  assert.deepEqual(confirmedEvt.data, { planId, revision: 2, by: 'lead' });
  assert.equal(confirmedEvt.cause, revised.seq);

  const created = only(written, 'task.created');
  assert.notEqual(created.data.parentId, null);
  if (created.data.parentId === null) throw new Error('子任务应有 parentId');
  assert.equal(created.data.planItemId, 'i2');
  assert.equal(created.data.parentId, taskId);
  assert.equal(created.data.revision, 2);
  assert.equal(created.cause, confirmedEvt.seq);

  assert.equal(allOf(written, 'task.ready').length, 0, '有依赖的新项不应立刻 ready');
  assert.equal(r.journal.view().plans[planId]?.status.value, 'active');
  assert.equal(r.journal.view().plans[planId]?.leadRevisions, 1);
  assert.equal(r.journal.view().plans[planId]?.confirmedRevision.value, 2);
  assert.equal(r.journal.view().plans[planId]?.taskOf.i2, created.data.taskId);

  await r.orch.shutdown();
});

test('开工后 lead revisePlan：删进行中项同批取消委派并 task.cancelled', async () => {
  const r = await rig(62, { agent: false });
  const { taskId } = await planFirst(r);
  const propose = await r.runtime.last().host.proposePlan([
    item('i1'),
    item('i2', {
      title: '写检查',
      expectedOutputs: [{ key: 'check', name: '检查', kind: 'file', origin: 'new', required: true }],
    }),
  ], '两件事');
  assert.equal(propose.ok, true, propose.text);
  assert.ok(propose.yield?.on.kind === 'plan_confirmation');
  await waiting(r, r.runtime.last().job, propose.yield.on);
  await settle();
  const planId = propose.yield.on.planId;
  await r.orch.confirmPlan(planId, 1, USER);
  await settle();

  const leadRun = r.runtime.runs.find((run) => run.job.role === 'lead' && run.job.purpose === 'work' && run.job.taskId === taskId);
  assert.ok(leadRun !== undefined, '确认后应有主管统筹委派');

  const childTaskId = r.journal.view().plans[planId]?.taskOf.i1;
  assert.ok(childTaskId !== undefined);
  const memberRun = r.runtime.runs.find((run) => run.job.purpose === 'work' && run.job.taskId === childTaskId);
  assert.ok(memberRun !== undefined, '子任务应已开工');
  assert.equal(r.journal.view().tasks[childTaskId]?.status.value, 'running');

  const head = r.journal.head();
  const result = await leadRun.host.revisePlan([{ op: 'remove', itemId: 'i1' }], '这项不做了');
  assert.equal(result.ok, true, result.text);
  await settle();

  const written = await events(r.journal, head + 1);
  const revised = only(written, 'plan.revised');
  assert.equal(revised.data.revision, 2);
  assert.equal(revised.data.items.length, 1);
  assert.equal(revised.data.items[0]?.itemId, 'i2');

  const confirmedEvt = only(written, 'plan.confirmed');
  assert.deepEqual(confirmedEvt.data, { planId, revision: 2, by: 'lead' });

  const cancelledAsg = only(written, 'assignment.cancelled');
  assert.equal(cancelledAsg.data.reason, 'plan_changed');
  assert.equal(cancelledAsg.data.assignmentId, memberRun.job.assignmentId);
  assert.equal(cancelledAsg.cause, confirmedEvt.seq);

  const reported = only(written, 'assignment.reported');
  assert.equal(reported.data.outcome, 'cancelled');
  assert.equal(reported.data.assignmentId, memberRun.job.assignmentId);

  const cancelledTask = only(written, 'task.cancelled');
  assert.deepEqual(cancelledTask.data, { taskId: childTaskId, reason: 'plan_changed' });
  assert.equal(cancelledTask.cause, confirmedEvt.seq);

  assert.equal(r.journal.view().tasks[childTaskId]?.status.value, 'cancelled');
  assert.equal(r.journal.view().plans[planId]?.leadRevisions, 1);
  assert.ok(memberRun.calls.includes('stop:plan_changed'), `应停做事循环，实际 ${memberRun.calls.join(',')}`);
  assert.ok(r.aborted.some((a) => a.reason === 'plan_changed' && a.sel.assignmentId === memberRun.job.assignmentId));

  await r.orch.shutdown();
});

test('开工后 lead revisePlan：进行中改派同批 intervention.reassigned 并换委派', async () => {
  const r = await rig(63, { agent: false });
  const { taskId } = await planFirst(r);
  const propose = await r.runtime.last().host.proposePlan([
    item('i1'),
    item('i2', {
      title: '写检查',
      expectedOutputs: [{ key: 'check', name: '检查', kind: 'file', origin: 'new', required: true }],
    }),
  ], '两件事');
  assert.equal(propose.ok, true, propose.text);
  assert.ok(propose.yield?.on.kind === 'plan_confirmation');
  await waiting(r, r.runtime.last().job, propose.yield.on);
  await settle();
  const planId = propose.yield.on.planId;
  await r.orch.confirmPlan(planId, 1, USER);
  await settle();

  const leadRun = r.runtime.runs.find((run) => run.job.role === 'lead' && run.job.purpose === 'work' && run.job.taskId === taskId);
  assert.ok(leadRun !== undefined, '确认后应有主管统筹委派');

  const childTaskId = r.journal.view().plans[planId]?.taskOf.i1;
  assert.ok(childTaskId !== undefined);
  const fromAgentId = r.journal.view().tasks[childTaskId]?.assigneeAgentId.value;
  assert.ok(fromAgentId !== null && fromAgentId !== undefined);
  const memberRun = r.runtime.runs.find((run) => run.job.purpose === 'work' && run.job.taskId === childTaskId);
  assert.ok(memberRun !== undefined, '子任务应已开工');
  assert.equal(r.journal.view().tasks[childTaskId]?.status.value, 'running');

  const head = r.journal.head();
  const result = await leadRun.host.revisePlan([{
    op: 'update',
    itemId: 'i1',
    set: {
      assignee: {
        kind: 'new',
        slotKey: 'slot-i1-alt',
        name: '换人',
        role: { title: '实现', duties: '接手写页面' },
        modelRef: MODEL,
        layers: ['fs'],
      },
    },
  }], '换人做页面');
  assert.equal(result.ok, true, result.text);
  await settle();

  const written = await events(r.journal, head + 1);
  const revised = only(written, 'plan.revised');
  assert.equal(revised.data.revision, 2);

  const confirmedEvt = only(written, 'plan.confirmed');
  assert.deepEqual(confirmedEvt.data, { planId, revision: 2, by: 'lead' });

  const createdAgent = only(written, 'agent.created');
  assert.equal(createdAgent.data.fromPlan?.slotKey, 'slot-i1-alt');
  assert.equal(createdAgent.cause, confirmedEvt.seq);
  const toAgentId = createdAgent.data.agentId;
  assert.notEqual(toAgentId, fromAgentId);

  const updated = only(written, 'task.updated');
  assert.equal(updated.data.taskId, childTaskId);
  assert.equal(updated.data.set.assigneeAgentId, toAgentId);
  assert.equal(updated.cause, confirmedEvt.seq);

  const reassigned = only(written, 'intervention.reassigned');
  assert.deepEqual(reassigned.data, {
    taskId: childTaskId, fromAgentId, toAgentId, carryOver: 'evidence', newAgent: true,
  });
  assert.equal(reassigned.cause, confirmedEvt.seq);

  const cancelledAsg = only(written, 'assignment.cancelled');
  assert.equal(cancelledAsg.data.reason, 'reassigned');
  assert.equal(cancelledAsg.data.assignmentId, memberRun.job.assignmentId);
  assert.equal(cancelledAsg.cause, confirmedEvt.seq);

  const reported = only(written, 'assignment.reported');
  assert.equal(reported.data.outcome, 'cancelled');
  assert.equal(reported.data.assignmentId, memberRun.job.assignmentId);

  const createdAsg = only(written, 'assignment.created');
  assert.equal(createdAsg.data.reason, 'reassigned');
  assert.equal(createdAsg.data.assigneeAgentId, toAgentId);
  assert.equal(createdAsg.data.taskId, childTaskId);
  assert.equal(createdAsg.data.inheritsFrom, memberRun.job.assignmentId);
  assert.equal(createdAsg.data.carryOver, 'evidence');
  assert.equal(createdAsg.data.trigger, reassigned.seq);
  assert.equal(createdAsg.cause, confirmedEvt.seq);

  assert.equal(r.journal.view().tasks[childTaskId]?.assigneeAgentId.value, toAgentId);
  assert.ok(memberRun.calls.includes('stop:reassigned'), `应停原负责人循环，实际 ${memberRun.calls.join(',')}`);
  assert.ok(r.aborted.some((a) => a.reason === 'reassigned' && a.sel.assignmentId === memberRun.job.assignmentId));

  const newRun = r.runtime.runs.find((run) => run.job.assignmentId === createdAsg.data.assignmentId);
  assert.ok(newRun !== undefined, '新负责人应拿到做事循环');
  assert.equal(newRun.job.agent.agentId, toAgentId);

  await r.orch.shutdown();
});
