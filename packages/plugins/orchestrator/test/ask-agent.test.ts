// Agent Questions between the two (in English)04b Section 7 P2-06 Slice A: Ask busy teammates to write message.sent (Lands)deadline The other side.reply The questions were told.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PlanId, PlanItemInput } from '@product/protocol';
import { events, MODEL, only, rig, settle, USER, waiting, type FakeRun, type Rig } from './rig.js';

const MODELS = { plugin: 'builtin.models', version: '0.0.0' } as const;
const ASK_DEADLINE_MS = 15 * 60 * 1000;

function item(itemId: string, extra: Partial<PlanItemInput> = {}): PlanItemInput {
  return {
    itemId, title: itemId === 'i1' ? '写页面' : '写检查', brief: '做一个小页面',
    assignee: { kind: 'new', slotKey: `slot-${itemId}`, name: itemId === 'i1' ? '实现' : '测试', role: { title: '实现', duties: '写代码' }, modelRef: MODEL, layers: ['fs'] },
    layers: ['fs'], dependsOn: [],
    expectedOutputs: [{ key: 'page', name: '页面', kind: 'file', origin: 'new', required: true }],
    ...extra,
  };
}

async function confirmedPair(r: Rig): Promise<{ lead: string; member: FakeRun; leadRun: FakeRun }> {
  await r.orch.begin();
  const lead = r.orch.defaultAgentId();
  assert.ok(lead !== null);
  await r.journal.appendAs(MODELS, [{ type: 'provider.default_model_set', provenance: 'observed', actor: USER, scope: {}, data: { modelRef: MODEL } }]);
  await settle();
  const taskId = r.ids.next('tsk');
  await r.orch.createRootTask({ taskId, request: '写一个小页面并加检查', workspace: r.workspace, mode: { kind: 'adhoc' } }, USER);
  await settle();
  const items = [item('i1')];
  const proposed = await r.runtime.last().host.proposePlan(items, '先写页面');
  assert.equal(proposed.ok, true);
  assert.ok(proposed.yield?.on.kind === 'plan_confirmation');
  await waiting(r, r.runtime.last().job, proposed.yield.on);
  await settle();
  const planId = proposed.yield.on.planId as PlanId;
  await r.orch.confirmPlan(planId, 1, USER);
  await settle();
  const members = r.runtime.runs.filter((run) => run.job.role === 'member');
  const leads = r.runtime.runs.filter((run) => run.job.role === 'lead' && run.job.purpose === 'work');
  assert.equal(members.length, 1);
  assert.equal(leads.length, 1);
  const member = members[0];
  const leadRun = leads[0];
  assert.ok(member !== undefined && leadRun !== undefined);
  return { lead, member, leadRun };
}

test('ask：成员问忙着的主管写 message.sent（question、deadline、route），主管被告知；主管 reply 后成员被告知', async () => {
  const r = await rig(71, { agent: false });
  const { lead, member, leadRun } = await confirmedPair(r);
  const before = r.clock.now();
  const head = r.journal.head();
  const asked = await member.host.ask(lead, '用哪种布局', '单栏还是双栏？');
  assert.equal(asked.ok, true, asked.text);
  const sent = only(await events(r.journal, head + 1), 'message.sent');
  assert.deepEqual(sent.data.from, { kind: 'agent', agentId: member.job.agent.agentId });
  assert.deepEqual(sent.data.to, { kind: 'agent', agentId: lead });
  assert.equal(sent.data.kind, 'question');
  assert.equal(sent.data.deadline, before + ASK_DEADLINE_MS);
  assert.ok(sent.data.route === 'next_call' || sent.data.route === 'wake', `route=${sent.data.route}`);
  assert.deepEqual(asked.yield, {
    on: { kind: 'reply', messageId: sent.data.messageId, fromAgentId: lead },
    deadline: before + ASK_DEADLINE_MS,
  });
  assert.deepEqual(leadRun.inputs, [{ kind: 'message', messageId: sent.data.messageId }]);

  const replied = await leadRun.host.reply(sent.data.messageId, '用单栏', '用单栏布局');
  assert.equal(replied.ok, true, replied.text);
  assert.equal(r.journal.view().messages[sent.data.messageId]?.status.value, 'answered');
  assert.ok(member.inputs.some((input) => input.kind === 'message'));
  member.end('completed');
  leadRun.end('completed');
  await r.orch.shutdown();
});

test('ask：不在本根团队的 Agent 拒绝，不写事件', async () => {
  const r = await rig(72, { agent: false });
  const { member } = await confirmedPair(r);
  const head = r.journal.head();
  const stranger = r.ids.next('agt');
  const refused = await member.host.ask(stranger, '问问', '你看呢？');
  assert.equal(refused.ok, false);
  assert.equal(r.journal.head(), head);
  member.end('completed');
  await r.orch.shutdown();
});

/** Two members, the second relying on the first: only after confirmation is done is the test is free (04b §7 consult). */
async function confirmedBusyAndIdle(r: Rig): Promise<{ member: FakeRun; idleAgentId: string }> {
  await r.orch.begin();
  const lead = r.orch.defaultAgentId();
  assert.ok(lead !== null);
  await r.journal.appendAs(MODELS, [{ type: 'provider.default_model_set', provenance: 'observed', actor: USER, scope: {}, data: { modelRef: MODEL } }]);
  await settle();
  const taskId = r.ids.next('tsk');
  await r.orch.createRootTask({ taskId, request: '写一个小页面并加检查', workspace: r.workspace, mode: { kind: 'adhoc' } }, USER);
  await settle();
  const items = [item('i1'), item('i2', { dependsOn: ['i1'] })];
  const proposed = await r.runtime.last().host.proposePlan(items, '先写页面再检查');
  assert.equal(proposed.ok, true);
  assert.ok(proposed.yield?.on.kind === 'plan_confirmation');
  await waiting(r, r.runtime.last().job, proposed.yield.on);
  await settle();
  await r.orch.confirmPlan(proposed.yield.on.planId as PlanId, 1, USER);
  await settle();
  const members = r.runtime.runs.filter((run) => run.job.role === 'member' && run.job.purpose === 'work');
  assert.equal(members.length, 1);
  const member = members[0];
  assert.ok(member !== undefined);
  const idle = Object.values(r.journal.view().tasks).find((task) => (
    task !== undefined && task.rootTaskId === taskId && task.root === undefined
    && task.assigneeAgentId.value !== null && task.assigneeAgentId.value !== member.job.agent.agentId
  ));
  assert.ok(idle?.assigneeAgentId.value);
  return { member, idleAgentId: idle.assigneeAgentId.value };
}

test('ask：成员问闲着的队友开答疑委派（consult），对方 reply 后委派 via reply 结束', async () => {
  const r = await rig(73, { agent: false });
  const { member, idleAgentId } = await confirmedBusyAndIdle(r);
  const before = r.clock.now();
  const head = r.journal.head();
  const asked = await member.host.ask(idleAgentId, '检查标准', '要不要截图？');
  assert.equal(asked.ok, true, asked.text);
  await settle();
  const written = await events(r.journal, head + 1);
  const sent = only(written, 'message.sent');
  const created = only(written, 'assignment.created');
  assert.equal(sent.data.kind, 'question');
  assert.equal(sent.data.route, 'consult');
  assert.equal(sent.data.deadline, before + ASK_DEADLINE_MS);
  assert.deepEqual(sent.data.to, { kind: 'agent', agentId: idleAgentId });
  assert.equal(created.data.purpose, 'consult');
  assert.equal(created.data.reason, 'consult');
  assert.equal(created.data.consultFor, sent.data.messageId);
  assert.equal(created.data.taskId, member.job.taskId);
  assert.deepEqual(created.data.requester, { kind: 'agent', agentId: member.job.agent.agentId });
  assert.deepEqual(asked.yield, {
    on: { kind: 'reply', messageId: sent.data.messageId, fromAgentId: idleAgentId },
    deadline: before + ASK_DEADLINE_MS,
  });

  const consult = r.runtime.runs.find((run) => run.job.purpose === 'consult' && run.job.agent.agentId === idleAgentId);
  assert.ok(consult !== undefined, '答疑委派应拿到席位开工');
  const replied = await consult.host.reply(sent.data.messageId, '要截图', '交付时附一张截图');
  assert.equal(replied.ok, true, replied.text);
  assert.equal(r.journal.view().messages[sent.data.messageId]?.status.value, 'answered');
  assert.equal(r.journal.view().assignments[consult.job.assignmentId]?.status.value, 'completed');
  const completed = only(
    (await events(r.journal, head + 1)).filter((e) => e.type === 'assignment.completed'),
    'assignment.completed',
  );
  assert.equal(completed.data.assignmentId, consult.job.assignmentId);
  assert.equal(completed.data.via, 'reply');
  assert.ok(member.inputs.some((input) => input.kind === 'message'));
  member.end('completed');
  consult.end('completed');
  await r.orch.shutdown();
});

test('sendMessage：成员通知闲着的队友写 message.sent（notice、route held），不当场告知', async () => {
  const r = await rig(74, { agent: false });
  const { member, idleAgentId } = await confirmedBusyAndIdle(r);
  const head = r.journal.head();
  const sent = await member.host.sendMessage(idleAgentId, '进度', '页面草稿已提交');
  assert.equal(sent.ok, true, sent.text);
  const written = only(await events(r.journal, head + 1), 'message.sent');
  assert.equal(written.data.kind, 'notice');
  assert.equal(written.data.route, 'held');
  assert.deepEqual(written.data.to, { kind: 'agent', agentId: idleAgentId });
  assert.equal(r.journal.view().messages[written.data.messageId]?.status.value, 'pending');
  assert.equal(
    r.runtime.runs.filter((run) => run.job.agent.agentId === idleAgentId).flatMap((run) => run.inputs).length,
    0,
  );
  member.end('completed');
  await r.orch.shutdown();
});
