// plan_first Start of work (in the case of 04b Section 1.1, 9.3; P2-03 Slice A): Temporary team with built-in supervisor (default)Agent- To plan, no sub-missions before confirmation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { OrchestratorError } from '@product/contracts';
import type { ModelRef, SourceRef } from '@product/protocol';
import { events, MODEL, only, rig, settle, summary, types, USER, type Rig } from './rig.js';

const MODELS: SourceRef = { plugin: 'builtin.models', version: '0.0.0' };
const OTHER: ModelRef = { providerId: 'fake', modelId: 'n' };

async function setDefault(r: Rig, modelRef: ModelRef | null): Promise<void> {
  await r.journal.appendAs(MODELS, [{ type: 'provider.default_model_set', provenance: 'observed', actor: USER, scope: {}, data: { modelRef } }]);
}

async function withLead(r: Rig): Promise<string> {
  await r.orch.begin();
  const lead = r.orch.defaultAgentId();
  assert.ok(lead !== null);
  return lead;
}

test('临时组队：有默认 Agent 且默认模型可用时，同一批写 plan_first 根任务和拟方案委派，随后 lead 拿席位', async () => {
  const r = await rig(31, { agent: false });
  const lead = await withLead(r);
  await setDefault(r, MODEL);
  await settle();
  const head = r.journal.head();
  const taskId = r.ids.next('tsk');
  const returned = await r.orch.createRootTask({
    taskId, request: '写一个小页面并加检查', workspace: r.workspace, mode: { kind: 'adhoc' },
    budget: { limitMicros: 1_000_000, currency: 'CNY' },
  }, USER);
  await settle();
  assert.equal(returned, taskId);
  const written = await events(r.journal, head + 1);
  assert.deepEqual(types(written), ['task.created', 'usage.budget_set', 'assignment.created', 'assignment.started']);
  const created = only(written, 'task.created').data;
  assert.equal(created.parentId, null);
  assert.equal(created.start, 'plan_first');
  assert.deepEqual(created.team, { source: 'adhoc' });
  assert.equal(created.leadAgentId, lead);
  const asg = only(written, 'assignment.created').data;
  assert.equal(asg.purpose, 'plan');
  assert.equal(asg.reason, 'initial');
  assert.equal(asg.assigneeAgentId, lead);
  assert.deepEqual(asg.modelRef, MODEL);
  assert.deepEqual(asg.requester, { kind: 'user' });
  assert.equal(r.journal.view().tasks[taskId]?.status.value, 'planning');
  const job = r.runtime.last().job;
  assert.equal(job.purpose, 'plan');
  assert.equal(job.role, 'lead');
  assert.equal(job.agent.agentId, lead);
  const memberWork = Object.values(r.journal.view().assignments).filter((a) => a.purpose === 'work' && a.taskId !== taskId);
  assert.equal(memberWork.length, 0, '确认前没有子任务的干活委派');
  await r.orch.shutdown();
});

test('临时组队：没设默认模型、不可用、没有默认 Agent 都拒绝且不写任务', async () => {
  const r = await rig(32, { agent: false });
  await withLead(r);
  const input = { request: '写周报', workspace: r.workspace, mode: { kind: 'adhoc' as const } };
  let head = r.journal.head();
  await assert.rejects(
    r.orch.createRootTask({ ...input, taskId: r.ids.next('tsk') }, USER),
    (e: OrchestratorError) => e.code === 'precondition_failed' && e.domain === 'default_model_not_set',
  );
  assert.equal(r.journal.head(), head);

  await setDefault(r, OTHER);
  r.models.push(summary(OTHER, false));
  await settle();
  head = r.journal.head();
  await assert.rejects(
    r.orch.createRootTask({ ...input, taskId: r.ids.next('tsk') }, USER),
    (e: OrchestratorError) => e.code === 'precondition_failed' && e.domain === 'default_model_unavailable' && e.message === '未配置密钥',
  );
  assert.equal(r.journal.head(), head);

  const noLead = await rig(33);
  assert.equal(noLead.orch.defaultAgentId(), null);
  head = noLead.journal.head();
  await assert.rejects(
    noLead.orch.createRootTask({ ...input, taskId: noLead.ids.next('tsk'), workspace: noLead.workspace }, USER),
    (e: OrchestratorError) => e.code === 'not_found' && e.message.includes('默认 Agent'),
  );
  assert.equal(noLead.journal.head(), head);
  await r.orch.shutdown();
  await noLead.orch.shutdown();
});
