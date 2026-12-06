// propose_plan (04b Section 4.1; P2-03 Slice B: To prepare a programme for submission, the system check is passed plan.proposed and yield Wait till you know.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentId, PlanItemInput } from '@product/protocol';
import { events, MODEL, only, rig, settle, types, USER, type Rig } from './rig.js';

const MODELS = { plugin: 'builtin.models', version: '0.0.0' } as const;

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
    itemId,
    title: '写页面',
    brief: '做一个小页面',
    assignee: {
      kind: 'new', slotKey: `slot-${itemId}`, name: '实现', role: { title: '实现', duties: '写代码' },
      modelRef: MODEL, layers: ['fs'],
    },
    layers: ['fs'],
    dependsOn: [],
    expectedOutputs: [{ key: 'page', name: '页面', kind: 'file', origin: 'new', required: true }],
    ...extra,
  };
}

test('propose_plan：检查通过写 plan.proposed，返回等确认；确认前没有子任务', async () => {
  const r = await rig(41, { agent: false });
  const { taskId, lead } = await planFirst(r);
  const head = r.journal.head();
  const items = [item('i1'), item('i2', { dependsOn: ['i1'], title: '写检查' })];
  const result = await r.runtime.last().host.proposePlan(items, '先写页面再写检查');
  await settle();
  assert.equal(result.ok, true);
  assert.match(result.text, /等用户确认/);
  assert.deepEqual(result.yield?.on, { kind: 'plan_confirmation', planId: only(await events(r.journal, head + 1), 'plan.proposed').data.planId });
  const written = await events(r.journal, head + 1);
  assert.deepEqual(types(written), ['plan.proposed']);
  const proposed = only(written, 'plan.proposed').data;
  assert.equal(proposed.rootTaskId, taskId);
  assert.equal(proposed.revision, 1);
  assert.equal(proposed.items.length, 2);
  assert.equal(proposed.items[0]?.provider, 'builtin');
  assert.deepEqual(proposed.rationale, { modelText: '先写页面再写检查' });
  assert.equal(r.journal.view().tasks[taskId]?.status.value, 'planning');
  assert.equal(r.journal.view().plans[proposed.planId]?.status.value, 'awaiting_confirmation');
  assert.equal(r.journal.view().plans[proposed.planId]?.leadAgentId, lead);
  const memberWork = Object.values(r.journal.view().assignments).filter((a) => a.purpose === 'work' && a.taskId !== taskId);
  assert.equal(memberWork.length, 0);
  await r.orch.shutdown();
});

test('propose_plan：项数、环、派给主管、不可用模型、坏网站都拦下且不写方案', async () => {
  const r = await rig(42, { agent: false });
  r.validateSites = (entries) => ({
    rules: [],
    problems: entries.filter((e) => e.includes(' ')).map((e) => `${e}：不是主机名，写成 example.com 或 *.example.com`),
  });
  const { lead } = await planFirst(r);
  const host = r.runtime.last().host;
  const head = () => r.journal.head();

  let before = head();
  let out = await host.proposePlan([], '空');
  assert.equal(out.ok, false);
  assert.ok((out.problems ?? []).some((p) => p.includes('1 至 20')));
  assert.equal(head(), before);

  before = head();
  out = await host.proposePlan([item('a', { dependsOn: ['b'] }), item('b', { dependsOn: ['a'] })], '有环');
  assert.equal(out.ok, false);
  assert.ok((out.problems ?? []).some((p) => p.includes('环')));
  assert.equal(head(), before);

  before = head();
  out = await host.proposePlan([item('me', { assignee: { kind: 'existing', agentId: lead as AgentId } })], '派给自己');
  assert.equal(out.ok, false);
  assert.ok((out.problems ?? []).some((p) => p.includes('主管')));
  assert.equal(head(), before);

  const bad: typeof MODEL = { providerId: 'fake', modelId: 'gone' };
  before = head();
  out = await host.proposePlan([item('m', { assignee: { kind: 'new', slotKey: 'x', name: 'x', role: { title: 'x', duties: 'x' }, modelRef: bad, layers: ['fs'] } })], '坏模型');
  assert.equal(out.ok, false);
  assert.ok((out.problems ?? []).some((p) => p.includes('模型')));
  assert.equal(head(), before);

  before = head();
  out = await host.proposePlan([item('site', { sites: ['not a host'] })], '坏网站');
  assert.equal(out.ok, false);
  assert.ok((out.problems ?? []).some((p) => p.includes('不是主机名')));
  assert.equal(head(), before);

  await r.orch.shutdown();
});

test('propose_plan：同一根任务重提写 plan.revised，仍等确认', async () => {
  const r = await rig(43, { agent: false });
  await planFirst(r);
  const host = r.runtime.last().host;
  const first = await host.proposePlan([item('i1')], '第一版');
  assert.equal(first.ok, true);
  assert.ok(first.yield?.on.kind === 'plan_confirmation');
  const planId = first.yield.on.planId;
  const head = r.journal.head();
  const second = await host.proposePlan([item('i1'), item('i2')], '第二版');
  await settle();
  assert.equal(second.ok, true);
  assert.deepEqual(second.yield?.on, { kind: 'plan_confirmation', planId });
  const written = await events(r.journal, head + 1);
  assert.deepEqual(types(written), ['plan.revised']);
  const revised = only(written, 'plan.revised').data;
  assert.equal(revised.planId, planId);
  assert.equal(revised.base, 1);
  assert.equal(revised.revision, 2);
  assert.equal(revised.items.length, 2);
  assert.equal(r.journal.view().plans[planId]?.latest.value.revision, 2);
  await r.orch.shutdown();
});
