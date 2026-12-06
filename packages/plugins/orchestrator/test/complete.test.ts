// complete + handoff.delivered (04b Section 6.1, 6.7; P2-05 Slice A: The sub-mission check is completed in the same series, hand over and back; downstream is ready and assigned.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PlanId, PlanItemInput } from '@product/protocol';
import { events, MODEL, only, rig, settle, toolStarted, types, USER, waiting, wrote, type FakeRun, type Rig } from './rig.js';

const MODELS = { plugin: 'builtin.models', version: '0.0.0' } as const;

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

test('complete：核对文件后同批写产出、完成、交接、回传；有下游则就绪并建委派', async () => {
  const r = await rig(61, { agent: false });
  const { lead, member, leadRun } = await confirmedMember(r, [
    item('i1'),
    item('i2', {
      dependsOn: ['i1'],
      title: '写检查',
      expectedOutputs: [{ key: 'check', name: '检查', kind: 'file', origin: 'new', required: true }],
    }),
  ]);
  await wrote(r, member.job, 'page.html', '<html></html>');
  const head = r.journal.head();
  await toolStarted(r, member.job, 'complete');
  const result = await member.host.complete([{ key: 'page', kind: 'file', path: 'page.html' }], '页面写好了');
  assert.equal(result.ok, true, result.text);
  const written = await events(r.journal, head + 1);
  // complete As to assignment.created;spaced hours and scheduling followed by assignment.started (04b Section 5.2, does not include the present instalment.
  const batch = types(written).filter((t) => t !== 'tool.call_requested' && t !== 'tool.call_started' && t !== 'assignment.started');
  assert.deepEqual(
    batch,
    ['artifact.recorded', 'assignment.completed', 'task.completed', 'handoff.delivered', 'assignment.reported', 'task.ready', 'assignment.created'],
  );
  assert.equal(only(written, 'assignment.completed').data.via, 'complete');
  const handoff = only(written, 'handoff.delivered').data;
  assert.equal(handoff.fromAgentId, member.job.agent.agentId);
  assert.equal(handoff.fromTaskId, member.job.taskId);
  assert.notEqual(handoff.forTaskId, null);
  assert.equal(handoff.fromStillBusy, false);
  assert.equal(handoff.sameAgent, false);
  const reported = only(written, 'assignment.reported').data;
  assert.equal(reported.outcome, 'completed');
  assert.deepEqual(reported.to, { kind: 'agent', agentId: lead });
  assert.equal(r.journal.view().tasks[member.job.taskId]?.status.value, 'completed');
  const ready = only(written, 'task.ready');
  assert.equal(ready.cause, only(written, 'task.completed').seq);
  assert.equal(only(written, 'assignment.created').data.reason, 'initial');
  assert.ok(leadRun.calls.some((c) => c.startsWith('notify:report')), '应告知主管有回传');
  member.end('completed');
  await r.orch.shutdown();
});

test('complete：没有下游时交接交回主管（forTaskId null）', async () => {
  const r = await rig(62, { agent: false });
  const { lead, member } = await confirmedMember(r, [item('i1')]);
  await wrote(r, member.job, 'page.html', '<html></html>');
  const head = r.journal.head();
  await toolStarted(r, member.job, 'complete');
  const result = await member.host.complete([{ key: 'page', kind: 'file', path: 'page.html' }], '好了');
  assert.equal(result.ok, true, result.text);
  const written = await events(r.journal, head + 1);
  const handoff = only(written, 'handoff.delivered').data;
  assert.equal(handoff.forTaskId, null);
  assert.equal(handoff.toAgentId, lead);
  assert.equal(handoff.sameAgent, false);
  assert.ok(!types(written).includes('task.ready'));
  member.end('completed');
  await r.orch.shutdown();
});

test('complete：声明对不上 required 预期产出时不写完成事件', async () => {
  const r = await rig(63, { agent: false });
  const { member } = await confirmedMember(r, [item('i1')]);
  const head = r.journal.head();
  await toolStarted(r, member.job, 'complete');
  const result = await member.host.complete([{ kind: 'text', name: '说明', text: '没有文件' }], '交差');
  assert.equal(result.ok, false);
  assert.ok((result.problems ?? []).length > 0);
  assert.equal(r.journal.head(), head + 2, '只留下 tool.call_requested/started');
  assert.notEqual(r.journal.view().tasks[member.job.taskId]?.status.value, 'completed');
  member.end('failed', { kind: 'gave_up', message: '核对不过' });
  await r.orch.shutdown();
});
