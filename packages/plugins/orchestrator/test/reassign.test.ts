// User reassignment (%1)04b Section 10: Do not write task.updated The day after the day, the children who stopped were reassigned.retry Send it to the new guy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentId, PlanId, PlanItemInput } from '@product/protocol';
import { events, MODEL, only, rig, settle, USER, waiting, type Rig } from './rig.js';

function assigneeMark(assignee: { kind: string; slotKey?: string; agentId?: string }): string {
  return assignee.kind === 'existing' ? `existing:${assignee.agentId ?? ''}` : `new:${assignee.slotKey ?? ''}`;
}

const MODELS = { plugin: 'builtin.models', version: '0.0.0' } as const;

async function planFirst(r: Rig): Promise<{ taskId: string; lead: AgentId }> {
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

function item(itemId: string): PlanItemInput {
  return {
    itemId, title: '写页面', brief: '做一个小页面',
    assignee: { kind: 'new', slotKey: `slot-${itemId}`, name: '实现', role: { title: '实现', duties: '写代码' }, modelRef: MODEL, layers: ['fs'] },
    layers: ['fs'], dependsOn: [],
    expectedOutputs: [{ key: 'page', name: '页面', kind: 'file', origin: 'new', required: true }],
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

test('改派后重试派给新人：停下的子任务改派不改方案项，retry 的新委派是 toAgentId（Z-534）', async () => {
  const r = await rig(71, { agent: false });
  const { taskId, lead } = await planFirst(r);
  const planId = await confirmed(r);
  const childTaskId = r.journal.view().plans[planId]?.taskOf.i1;
  assert.ok(childTaskId !== undefined);
  assert.notEqual(childTaskId, taskId);
  const fromAgentId = r.journal.view().tasks[childTaskId]?.assigneeAgentId.value;
  assert.ok(fromAgentId !== null && fromAgentId !== undefined);
  assert.notEqual(fromAgentId, lead);
  const beforeItem = r.journal.view().plans[planId]?.latest.value.items.find((one) => one.itemId === 'i1');
  assert.ok(beforeItem !== undefined);
  const assigneeBefore = assigneeMark(beforeItem.assignee);

  await r.orch.stop({ kind: 'task', taskId: childTaskId }, USER);
  await settle();
  assert.equal(r.journal.view().tasks[childTaskId]?.status.value, 'stopped');

  await r.orch.reassign({ taskId: childTaskId, fromAgentId, to: lead, carryOver: 'none' }, USER);
  await settle();
  assert.equal(r.journal.view().tasks[childTaskId]?.assigneeAgentId.value, lead);
  const after = r.journal.view().plans[planId]?.latest.value.items.find((one) => one.itemId === 'i1');
  assert.ok(after !== undefined);
  assert.equal(assigneeMark(after.assignee), assigneeBefore);

  const head = r.journal.head();
  const retried = await r.orch.retry({ taskId: childTaskId }, USER);
  await settle();
  const written = await events(r.journal, head + 1);
  const created = only(written, 'assignment.created');
  assert.equal(created.data.assignmentId, retried);
  assert.equal(created.data.assigneeAgentId, lead);
  assert.equal(created.data.reason, 'retry');
  assert.equal(r.journal.view().tasks[childTaskId]?.assigneeAgentId.value, lead);
  await r.orch.shutdown();
});

test('进行中改派：取消原委派并给新人开新委派，不写 task.updated，方案项不变（04b 第 10 节）', async () => {
  const r = await rig(72, { agent: false });
  const { lead } = await planFirst(r);
  const planId = await confirmed(r);
  const childTaskId = r.journal.view().plans[planId]?.taskOf.i1;
  assert.ok(childTaskId !== undefined);
  const fromAgentId = r.journal.view().tasks[childTaskId]?.assigneeAgentId.value;
  assert.ok(fromAgentId !== null && fromAgentId !== undefined);
  const member = r.runtime.runs.find((run) => run.job.taskId === childTaskId && run.job.purpose === 'work');
  assert.ok(member !== undefined);
  const itemBefore = r.journal.view().plans[planId]?.latest.value.items.find((one) => one.itemId === 'i1');
  assert.ok(itemBefore !== undefined);
  const assigneeBefore = assigneeMark(itemBefore.assignee);

  const head = r.journal.head();
  const createdId = await r.orch.reassign({ taskId: childTaskId, fromAgentId, to: lead, carryOver: 'evidence' }, USER);
  await settle();
  const written = await events(r.journal, head + 1);
  assert.equal(written.some((e) => e.type === 'task.updated'), false);
  const reassigned = only(written, 'intervention.reassigned');
  assert.equal(reassigned.data.toAgentId, lead);
  assert.equal(reassigned.data.newAgent, false);
  const cancelled = only(written, 'assignment.cancelled');
  assert.equal(cancelled.data.reason, 'reassigned');
  assert.equal(cancelled.data.assignmentId, member.job.assignmentId);
  const created = only(written, 'assignment.created');
  assert.equal(created.data.assignmentId, createdId);
  assert.equal(created.data.reason, 'reassigned');
  assert.equal(created.data.assigneeAgentId, lead);
  assert.equal(created.data.trigger, reassigned.seq);
  assert.equal(created.data.carryOver, 'evidence');
  assert.equal(r.journal.view().tasks[childTaskId]?.assigneeAgentId.value, lead);
  const after = r.journal.view().plans[planId]?.latest.value.items.find((one) => one.itemId === 'i1');
  assert.ok(after !== undefined);
  assert.equal(assigneeMark(after.assignee), assigneeBefore);
  assert.ok(member.calls.includes('stop:reassigned'));
  assert.ok(r.aborted.some((a) => a.reason === 'reassigned' && a.sel.assignmentId === member.job.assignmentId));
  await r.orch.shutdown();
});

test('改给新 Agent：上限用 ceilingForNewAgent，进行中的委派交给这个新人', async () => {
  const ceiling = { maxMode: 'read_only' as const, layers: [], apps: 'any' as const, mcpServers: 'any' as const };
  const r = await rig(73, {
    agent: false,
    ceilingForNewAgent: () => ceiling,
  });
  const { lead } = await planFirst(r);
  const planId = await confirmed(r);
  const childTaskId = r.journal.view().plans[planId]?.taskOf.i1;
  assert.ok(childTaskId !== undefined);
  const fromAgentId = r.journal.view().tasks[childTaskId]?.assigneeAgentId.value;
  assert.ok(fromAgentId !== null && fromAgentId !== undefined);
  const head = r.journal.head();
  await r.orch.reassign({
    taskId: childTaskId, fromAgentId, carryOver: 'none',
    to: { name: '接手', role: { title: '实现', duties: '接着写' }, modelRef: MODEL, layers: ['fs'] },
  }, USER);
  await settle();
  const written = await events(r.journal, head + 1);
  const createdAgent = only(written, 'agent.created');
  assert.equal(createdAgent.data.origin, 'adhoc');
  assert.equal(createdAgent.data.parentAgentId, lead);
  assert.deepEqual(createdAgent.data.permissionCeiling, ceiling);
  const reassigned = only(written, 'intervention.reassigned');
  assert.equal(reassigned.data.newAgent, true);
  assert.equal(reassigned.data.toAgentId, createdAgent.data.agentId);
  assert.equal(only(written, 'assignment.created').data.assigneeAgentId, createdAgent.data.agentId);
  assert.equal(r.journal.view().tasks[childTaskId]?.assigneeAgentId.value, createdAgent.data.agentId);
  await r.orch.shutdown();
});
