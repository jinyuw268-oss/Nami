// return_for_revision (04b Section 6.6; P2-05 Slice B: Revert completed upstream, same batch task.reopened With the new assignment, caller yield Wait up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PlanId, PlanItemInput, TaskId } from '@product/protocol';
import { events, MODEL, only, rig, settle, toolStarted, types, USER, waiting, wrote, type FakeRun, type Rig } from './rig.js';

const MODELS = { plugin: 'builtin.models', version: '0.0.0' } as const;
const SYSTEM = { kind: 'system' as const, module: 'orchestrator' };

function item(itemId: string, extra: Partial<PlanItemInput> = {}): PlanItemInput {
  return {
    itemId, title: itemId === 'i1' ? '写页面' : '写检查', brief: '做一个小页面',
    assignee: { kind: 'new', slotKey: `slot-${itemId}`, name: itemId === 'i1' ? '实现' : '测试', role: { title: '实现', duties: '写代码' }, modelRef: MODEL, layers: ['fs'] },
    layers: ['fs'], dependsOn: [],
    expectedOutputs: [{ key: 'page', name: '页面', kind: 'file', origin: 'new', required: true }],
    ...extra,
  };
}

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

async function proposed(r: Rig, items: PlanItemInput[]): Promise<PlanId> {
  const result = await r.runtime.last().host.proposePlan(items, '先写页面再写检查');
  assert.equal(result.ok, true);
  assert.ok(result.yield?.on.kind === 'plan_confirmation');
  await waiting(r, r.runtime.last().job, result.yield.on);
  await settle();
  return result.yield.on.planId;
}

async function confirmedMember(r: Rig, items: PlanItemInput[]): Promise<{ lead: string; member: FakeRun; leadRun: FakeRun }> {
  const { lead } = await planFirst(r);
  const planId = await proposed(r, items);
  await r.orch.confirmPlan(planId, 1, USER);
  await settle();
  const members = r.runtime.runs.filter((run) => run.job.role === 'member');
  const leads = r.runtime.runs.filter((run) => run.job.role === 'lead' && run.job.purpose === 'work');
  assert.equal(members.length, 1, '应有一个成员干活委派');
  assert.equal(leads.length, 1, '应有一个主管统筹委派');
  const member = members[0];
  const leadRun = leads[0];
  assert.ok(member !== undefined && leadRun !== undefined);
  return { lead, member, leadRun };
}

async function completedChild(r: Rig): Promise<{ leadRun: FakeRun; member: FakeRun; childTaskId: TaskId }> {
  const { member, leadRun } = await confirmedMember(r, [item('i1')]);
  await wrote(r, member.job, 'page.html', '<html></html>');
  await toolStarted(r, member.job, 'complete');
  const done = await member.host.complete([{ key: 'page', kind: 'file', path: 'page.html' }], '页面写好了');
  assert.equal(done.ok, true, done.text);
  member.end('completed');
  await settle();
  return { leadRun, member, childTaskId: member.job.taskId };
}

test('return_for_revision：主管退回已完成子任务，同批写 reopened 与新委派并 yield 等上游', async () => {
  const r = await rig(71, { agent: false });
  const { leadRun, member, childTaskId } = await completedChild(r);
  const head = r.journal.head();
  await toolStarted(r, leadRun.job, 'return_for_revision');
  const result = await leadRun.host.returnForRevision(childTaskId, '缺一节说明');
  assert.equal(result.ok, true, result.text);
  assert.deepEqual(result.yield?.on, { kind: 'upstream', taskIds: [childTaskId] });
  const written = await events(r.journal, head + 1);
  // Back to the same batch as assignment.created;spaced hours and scheduling followed by assignment.started (04b Section 5.2, does not include the present instalment.
  const batch = types(written).filter((t) => t !== 'tool.call_requested' && t !== 'tool.call_started' && t !== 'assignment.started');
  assert.deepEqual(batch, ['task.reopened', 'assignment.created']);
  const reopened = only(written, 'task.reopened').data;
  assert.equal(reopened.taskId, childTaskId);
  assert.equal(reopened.byAgentId, leadRun.job.agent.agentId);
  assert.equal(reopened.returnCount, 1);
  assert.deepEqual(reopened.reason, { modelText: '缺一节说明' });
  const created = only(written, 'assignment.created').data;
  assert.equal(created.taskId, childTaskId);
  assert.equal(created.assigneeAgentId, member.job.agent.agentId);
  assert.equal(created.reason, 'reopened');
  assert.equal(created.inheritsFrom, member.job.assignmentId);
  assert.equal(created.attempt, 2);
  assert.equal(created.trigger, only(written, 'task.reopened').seq);
  // Back to the mission first.ready;after dispatch assignment.started I'm guessing.running (with complete (As agreed to, work began on the same basis)
  assert.equal(r.journal.view().tasks[childTaskId]?.status.value, 'running');
  assert.equal(r.journal.view().tasks[childTaskId]?.returnCount, 1);
  leadRun.end('completed');
  await r.orch.shutdown();
});

test('return_for_revision：任务未完成时不写事件', async () => {
  const r = await rig(72, { agent: false });
  const { member, leadRun } = await confirmedMember(r, [item('i1')]);
  const head = r.journal.head();
  await toolStarted(r, leadRun.job, 'return_for_revision');
  const result = await leadRun.host.returnForRevision(member.job.taskId, '还没交就退');
  assert.equal(result.ok, false);
  assert.equal(r.journal.head(), head + 2, '只留下 tool.call_requested/started');
  member.end('failed', { kind: 'gave_up', message: '未完成' });
  leadRun.end('cancelled');
  await r.orch.shutdown();
});

test('return_for_revision：已退回 3 次后再退回被拒', async () => {
  const r = await rig(73, { agent: false });
  const { leadRun, member, childTaskId } = await completedChild(r);
  const scope = {
    rootTaskId: leadRun.job.rootTaskId, taskId: childTaskId, agentId: member.job.agent.agentId, assignmentId: member.job.assignmentId,
  };
  // - Put it on.returnCount Push to three and keep the mission still.completed (04b Section 6.6 4 Rejected 4 times). 6
  for (const n of [1, 2, 3]) {
    await r.journal.append([
      {
        type: 'task.reopened', provenance: 'observed', actor: { kind: 'agent', agentId: leadRun.job.agent.agentId },
        scope: { rootTaskId: leadRun.job.rootTaskId, taskId: childTaskId },
        data: { taskId: childTaskId, byAgentId: leadRun.job.agent.agentId, reason: { modelText: `第 ${n} 次` }, returnCount: n },
      },
      {
        type: 'task.completed', provenance: 'observed', actor: SYSTEM, scope,
        data: { taskId: childTaskId, artifacts: [], assignmentId: member.job.assignmentId },
      },
    ]);
  }
  assert.equal(r.journal.view().tasks[childTaskId]?.returnCount, 3);
  assert.equal(r.journal.view().tasks[childTaskId]?.status.value, 'completed');
  const head = r.journal.head();
  await toolStarted(r, leadRun.job, 'return_for_revision');
  const fourth = await leadRun.host.returnForRevision(childTaskId, '还要改');
  assert.equal(fourth.ok, false);
  assert.match(fourth.text, /已退回 3 次/);
  assert.equal(r.journal.head(), head + 2);
  leadRun.end('cancelled');
  await r.orch.shutdown();
});
