// confirm / revise / discard (04b Section 4.2; P2-03 Slice C: Confirmation of writing once before start of work, revision pending confirmation, cancellation of proposed programme and root tasks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventEnvelope, EventType, PlanId, PlanItemInput } from '@product/protocol';
import { OrchestratorFailure } from '../src/index.js';
import { events, MODEL, only, rig, settle, types, USER, waiting, type Rig } from './rig.js';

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

async function proposed(r: Rig, items: PlanItemInput[] = [item('i1'), item('i2', { dependsOn: ['i1'], title: '写检查' })]): Promise<PlanId> {
  const result = await r.runtime.last().host.proposePlan(items, '先写页面再写检查');
  assert.equal(result.ok, true);
  assert.ok(result.yield?.on.kind === 'plan_confirmation');
  await waiting(r, r.runtime.last().job, result.yield.on);
  await settle();
  return result.yield.on.planId;
}

test('confirmPlan：一次写入落地；修订号/已确认拒绝；同批 cause 指向 plan.confirmed', async () => {
  const r = await rig(51, { agent: false });
  const { taskId, lead } = await planFirst(r);
  const planId = await proposed(r);
  const head = r.journal.head();
  await assert.rejects(() => r.orch.confirmPlan(planId, 9, USER), (err: unknown) => {
    assert.ok(err instanceof OrchestratorFailure);
    assert.equal(err.domain, 'plan.revision_mismatch');
    return true;
  });
  assert.equal(r.journal.head(), head);
  await r.orch.confirmPlan(planId, 1, USER);
  await settle();
  const written = await events(r.journal, head + 1);
  const confirmed = only(written, 'plan.confirmed');
  assert.deepEqual(confirmed.data, { planId, revision: 1, by: 'user' });
  assert.equal(allOf(written, 'agent.created').length, 2);
  for (const e of allOf(written, 'agent.created')) {
    assert.equal(e.data.fromPlan?.planId, planId);
    assert.equal(e.data.origin, 'adhoc');
    assert.equal(e.data.parentAgentId, lead);
  }
  assert.equal(allOf(written, 'task.created').length, 2);
  assert.equal(allOf(written, 'task.ready').length, 1);
  assert.equal(only(written, 'assignment.completed').data.via, 'plan_confirmed');
  assert.equal(only(written, 'agent.waiting_ended').data.outcome, 'closed');
  const work = allOf(written, 'assignment.created');
  assert.ok(work.some((e) => e.data.purpose === 'work' && e.data.taskId === taskId && e.data.assigneeAgentId === lead));
  assert.ok(work.some((e) => e.data.purpose === 'work' && e.data.taskId !== taskId));
  assert.equal(r.journal.view().plans[planId]?.status.value, 'active');
  assert.equal(r.journal.view().tasks[taskId]?.status.value, 'running');
  const startedAt = written.findIndex((e) => e.type === 'assignment.started');
  const batch = startedAt < 0 ? written : written.slice(0, startedAt);
  for (const e of batch.slice(1)) assert.equal(e.cause, confirmed.seq, `${e.type} 应指向同批 plan.confirmed`);
  const after = r.journal.head();
  await assert.rejects(() => r.orch.confirmPlan(planId, 1, USER), (err: unknown) => {
    assert.ok(err instanceof OrchestratorFailure);
    assert.equal(err.domain, 'plan.not_pending');
    return true;
  });
  assert.equal(r.journal.head(), after);
  await r.orch.shutdown();
});

test('[Z-350] 确认方案时把方案项的附件 ref 解成全文写进子任务', async () => {
  const r = await rig(57, { agent: false });
  await r.orch.begin();
  assert.ok(r.orch.defaultAgentId() !== null);
  await r.journal.appendAs(MODELS, [{ type: 'provider.default_model_set', provenance: 'observed', actor: USER, scope: {}, data: { modelRef: MODEL } }]);
  await settle();
  const blob = await r.journal.blobs.put(Uint8Array.of(1, 2, 3, 4), 'image/png');
  const taskId = r.ids.next('tsk');
  await r.orch.createRootTask({
    taskId, request: '看这张图', workspace: r.workspace, mode: { kind: 'adhoc' },
    userAttachments: [{ blob, name: '图.png' }],
  }, USER);
  await settle();
  const ref = `att:${blob.hash.slice(0, 12)}`;
  const planId = await proposed(r, [item('i1', { userAttachments: [ref] })]);
  const head = r.journal.head();
  await r.orch.confirmPlan(planId, 1, USER);
  await settle();
  const created = allOf(await events(r.journal, head + 1), 'task.created').find((e) => e.data.parentId !== null);
  assert.ok(created);
  if (created === undefined || created.data.parentId === null) return;
  assert.deepEqual(created.data.userAttachments, [{ blob, name: '图.png', ref, kind: 'image' }]);
  assert.deepEqual(created.blobs, [blob]);
  await r.orch.shutdown();
});

test('revisePlan / discardPlan：开工前改方案仍待确认；放弃取消拟方案与根任务', async () => {
  const r = await rig(53, { agent: false });
  const { taskId } = await planFirst(r);
  const planId = await proposed(r, [item('i1')]);
  const head = r.journal.head();
  assert.equal(await r.orch.revisePlan(planId, 1, [{ op: 'add', item: item('i2', { title: '写检查', dependsOn: ['i1'] }) }], USER), 2);
  const revised = only(await events(r.journal, head + 1), 'plan.revised').data;
  assert.equal(revised.revision, 2);
  assert.equal(revised.items.length, 2);
  assert.equal(r.journal.view().plans[planId]?.status.value, 'awaiting_confirmation');
  await assert.rejects(() => r.orch.revisePlan(planId, 1, [{ op: 'remove', itemId: 'i2' }], USER), (err: unknown) => {
    assert.ok(err instanceof OrchestratorFailure);
    assert.equal(err.domain, 'plan.revision_mismatch');
    return true;
  });
  const beforeDiscard = r.journal.head();
  await r.orch.discardPlan(planId, USER);
  await settle();
  const discarded = await events(r.journal, beforeDiscard + 1);
  assert.ok(types(discarded).includes('plan.discarded'));
  assert.equal(only(discarded, 'assignment.cancelled').data.reason, 'parent_cancelled');
  assert.equal(only(discarded, 'task.cancelled').data.reason, 'plan_discarded');
  assert.equal(r.journal.view().plans[planId]?.status.value, 'discarded');
  assert.equal(r.journal.view().tasks[taskId]?.status.value, 'cancelled');
  await r.orch.shutdown();
});
