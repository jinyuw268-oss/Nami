// Stop a submission. Stop one.Agent (04b Section 10, section 10.3).12 No separate entries: 2-14 is the three points of time for the entire mission, 2-13 is the correction.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentId, EventEnvelope, PlanItemInput, TaskId } from '@product/protocol';
import { events, MODEL, only, rig, settle, types, USER, waiting, type FakeRun, type Rig } from './rig.js';

const MODELS = { plugin: 'builtin.models', version: '0.0.0' } as const;

function item(itemId: string, agentId: AgentId, extra: Partial<PlanItemInput> = {}): PlanItemInput {
  return {
    itemId, title: itemId, brief: '做一下',
    assignee: { kind: 'existing', agentId },
    layers: ['fs'], dependsOn: [],
    expectedOutputs: [{ key: 'out', name: '结果', kind: 'file', origin: 'new', required: true }],
    ...extra,
  };
}

async function worker(r: Rig): Promise<AgentId> {
  await r.orch.begin();
  const lead = r.orch.defaultAgentId();
  assert.ok(lead !== null);
  await r.journal.appendAs(MODELS, [{
    type: 'provider.default_model_set', provenance: 'observed', actor: USER, scope: {}, data: { modelRef: MODEL },
  }]);
  const agentId = r.ids.next('agt');
  await r.journal.append([{
    type: 'agent.created', provenance: 'observed', actor: USER, scope: { agentId },
    data: {
      agentId, name: '实现', role: { title: '实现', duties: '写代码' }, modelRef: MODEL, avatarRef: 'builtin.a', avatarPinned: false,
      origin: 'adhoc', parentAgentId: lead, layers: ['fs'], skills: 'all', mcpServers: [], providerId: 'builtin',
      permissionCeiling: { maxMode: 'workspace_auto', layers: ['fs'], apps: 'any', mcpServers: 'any' },
    },
  }]);
  await settle();
  return agentId;
}

async function confirmed(r: Rig, items: PlanItemInput[]): Promise<{ rootId: TaskId; leadRun: FakeRun }> {
  const rootId = r.ids.next('tsk');
  await r.orch.createRootTask({ taskId: rootId, request: '做两件事', workspace: r.workspace, mode: { kind: 'adhoc' } }, USER);
  await settle();
  const leadRun = r.runtime.last();
  const proposed = await leadRun.host.proposePlan(items, '先做上游');
  assert.equal(proposed.ok, true);
  assert.equal(proposed.yield?.on.kind, 'plan_confirmation');
  if (proposed.yield?.on.kind !== 'plan_confirmation') throw new Error('方案没进入等确认');
  await waiting(r, leadRun.job, proposed.yield.on);
  await settle();
  await r.orch.confirmPlan(proposed.yield.on.planId, 1, USER);
  await settle();
  return { rootId, leadRun };
}

test('停一个子任务：取消该委派并停下，根任务继续，下游不就绪；随后能重试', async () => {
  const r = await rig(71, { agent: false });
  const agentId = await worker(r);
  const { rootId } = await confirmed(r, [
    item('up', agentId),
    item('down', agentId, { dependsOn: ['up'], title: '下游' }),
  ]);
  const member = r.runtime.runs.find((run) => run.job.role === 'member');
  const leadRun = r.runtime.runs.find((run) => run.job.role === 'lead' && run.job.purpose === 'work');
  assert.ok(member !== undefined && leadRun !== undefined);
  const upId = member.job.taskId;
  const down = Object.values(r.journal.view().tasks).find((task) => task.planItemId === 'down');
  assert.ok(down !== undefined);
  const head = r.journal.head();
  await r.orch.stop({ kind: 'task', taskId: upId }, USER);
  await settle();
  const written = await events(r.journal, head + 1);
  assert.deepEqual(types(written), ['intervention.stop_requested', 'assignment.cancelled', 'assignment.reported', 'task.stopped']);
  assert.equal(only(written, 'assignment.cancelled').data.reason, 'stopped');
  assert.equal(only(written, 'task.stopped').data.by, 'task');
  assert.equal(only(written, 'task.stopped').data.taskId, upId);
  assert.equal(r.journal.view().tasks[rootId]?.status.value, 'running');
  assert.equal(r.journal.view().tasks[upId]?.status.value, 'stopped');
  assert.equal(r.journal.view().tasks[down.taskId]?.status.value, 'pending');
  assert.equal(written.some((e) => e.type === 'task.ready'), false);
  assert.deepEqual(r.journal.view().tasks[down.taskId]?.blockedBy.value, [upId]);
  assert.deepEqual(r.aborted, [{ sel: { assignmentId: member.job.assignmentId }, reason: 'stopped' }]);
  assert.deepEqual(member.calls, ['stop:stopped']);
  assert.deepEqual(leadRun.calls, []);
  const retried = await r.orch.retry({ taskId: upId }, USER);
  await settle();
  assert.equal(r.journal.view().tasks[upId]?.status.value, 'running');
  assert.equal(r.journal.view().tasks[down.taskId]?.status.value, 'pending');
  const stoppedAt = written.at(-1)?.seq;
  assert.ok(stoppedAt !== undefined);
  const again = await events(r.journal, stoppedAt + 1);
  assert.equal(only(again, 'assignment.created').data.reason, 'retry');
  assert.equal(only(again, 'assignment.created').data.assignmentId, retried);
  assert.equal(only(again, 'assignment.created').data.inheritsFrom, member.job.assignmentId);
  assert.equal(only(again, 'assignment.created').data.trigger, only(again, 'intervention.retry_requested').seq);
});

test('停一个 Agent：没开工的任务也停下；停主管时根任务停下，下属照常', async () => {
  const r = await rig(72, { agent: false });
  const agentId = await worker(r);
  const { rootId } = await confirmed(r, [
    item('up', agentId),
    item('down', agentId, { dependsOn: ['up'], title: '下游' }),
  ]);
  const member = r.runtime.runs.find((run) => run.job.role === 'member');
  const leadRun = r.runtime.runs.find((run) => run.job.role === 'lead' && run.job.purpose === 'work');
  assert.ok(member !== undefined && leadRun !== undefined);
  const down = Object.values(r.journal.view().tasks).find((task) => task.planItemId === 'down');
  assert.ok(down !== undefined);
  await r.orch.stop({ kind: 'agent', agentId, rootTaskId: rootId }, USER);
  await settle();
  assert.equal(r.journal.view().tasks[member.job.taskId]?.status.value, 'stopped');
  assert.equal(r.journal.view().tasks[down.taskId]?.status.value, 'stopped');
  assert.equal(r.journal.view().tasks[rootId]?.status.value, 'running');
  assert.deepEqual(r.aborted, [{ sel: { agentId, rootTaskId: rootId }, reason: 'stopped' }]);
  assert.deepEqual(member.calls, ['stop:stopped']);
  assert.deepEqual(leadRun.calls, []);

  const other = await rig(73, { agent: false });
  const otherAgent = await worker(other);
  const lead = other.orch.defaultAgentId();
  assert.ok(lead !== null);
  const second = await confirmed(other, [item('only', otherAgent)]);
  const still = other.runtime.runs.find((run) => run.job.role === 'member');
  assert.ok(still !== undefined);
  await other.orch.stop({ kind: 'agent', agentId: lead, rootTaskId: second.rootId }, USER);
  await settle();
  assert.equal(other.journal.view().tasks[second.rootId]?.status.value, 'stopped');
  assert.equal(other.journal.view().tasks[still.job.taskId]?.status.value, 'running');
  assert.deepEqual(still.calls, []);
});

test('停整个根任务：未结束的子任务一并 task.cancelled（stopped_root），根任务最后取消', async () => {
  const r = await rig(74, { agent: false });
  const agentId = await worker(r);
  const { rootId } = await confirmed(r, [
    item('up', agentId),
    item('down', agentId, { dependsOn: ['up'], title: '下游' }),
  ]);
  const member = r.runtime.runs.find((run) => run.job.role === 'member');
  const down = Object.values(r.journal.view().tasks).find((task) => task.planItemId === 'down');
  assert.ok(member !== undefined && down !== undefined);
  const head = r.journal.head();
  await r.orch.stop({ kind: 'root', rootTaskId: rootId }, USER);
  await settle();
  const written = await events(r.journal, head + 1);
  const assignments = written.filter((e) => e.type === 'assignment.cancelled');
  const tasks = written.filter((e): e is EventEnvelope<'task.cancelled'> => e.type === 'task.cancelled');
  assert.ok(assignments.length >= 1);
  const lastAssignment = Math.max(...assignments.map((e) => e.seq));
  const children = tasks.filter((e) => e.data.taskId !== rootId);
  const root = tasks.find((e) => e.data.taskId === rootId);
  assert.ok(root !== undefined);
  assert.equal(root.data.reason, 'stopped_root');
  assert.deepEqual(children.map((e) => e.data.taskId).sort(), [member.job.taskId, down.taskId].sort());
  for (const event of children) {
    assert.equal(event.data.reason, 'stopped_root');
    assert.ok(event.seq > lastAssignment);
    assert.ok(event.seq < root.seq);
  }
  assert.equal(r.journal.view().tasks[rootId]?.status.value, 'cancelled');
  assert.equal(r.journal.view().tasks[member.job.taskId]?.status.value, 'cancelled');
  assert.equal(r.journal.view().tasks[down.taskId]?.status.value, 'cancelled');
});

test('取消子任务：停下或失败的写成 task.cancelled（reason user），下游仍被上游卡住，主管收到系统通知', async () => {
  const r = await rig(84, { agent: false });
  const agentId = await worker(r);
  const { rootId } = await confirmed(r, [
    item('up', agentId),
    item('down', agentId, { dependsOn: ['up'], title: '下游' }),
  ]);
  const member = r.runtime.runs.find((run) => run.job.role === 'member');
  const leadRun = r.runtime.runs.find((run) => run.job.role === 'lead' && run.job.purpose === 'work');
  const lead = r.orch.defaultAgentId();
  assert.ok(member !== undefined && leadRun !== undefined && lead !== null);
  const upId = member.job.taskId;
  const down = Object.values(r.journal.view().tasks).find((task) => task.planItemId === 'down');
  assert.ok(down !== undefined);
  await r.orch.stop({ kind: 'task', taskId: upId }, USER);
  await settle();
  assert.equal(r.journal.view().tasks[upId]?.status.value, 'stopped');
  assert.deepEqual(r.journal.view().tasks[down.taskId]?.blockedBy.value, [upId]);
  const before = leadRun.inputs.length;
  const head = r.journal.head();
  await r.orch.cancelTask(upId, USER);
  await settle();
  const written = await events(r.journal, head + 1);
  assert.deepEqual(types(written), ['task.cancelled', 'message.sent']);
  assert.equal(only(written, 'task.cancelled').data.reason, 'user');
  assert.equal(only(written, 'task.cancelled').data.taskId, upId);
  const notice = only(written, 'message.sent');
  assert.equal(notice.data.kind, 'notice');
  assert.deepEqual(notice.data.from, { kind: 'system' });
  assert.deepEqual(notice.data.to, { kind: 'agent', agentId: lead });
  assert.equal(notice.data.route, 'next_call');
  assert.equal(notice.data.summary, '《up》已取消');
  assert.equal(r.journal.view().tasks[upId]?.status.value, 'cancelled');
  assert.equal(r.journal.view().tasks[rootId]?.status.value, 'running');
  assert.deepEqual(r.journal.view().tasks[down.taskId]?.blockedBy.value, [upId]);
  assert.deepEqual(leadRun.inputs.slice(before).map((input) => input.kind), ['message']);

  const failed = await rig(85, { agent: false });
  const failedAgent = await worker(failed);
  await confirmed(failed, [item('gone', failedAgent), item('later', failedAgent, { dependsOn: ['gone'], title: '下游' })]);
  const workerRun = failed.runtime.runs.find((run) => run.job.role === 'member');
  const leadOfFailed = failed.runtime.runs.find((run) => run.job.role === 'lead' && run.job.purpose === 'work');
  const failedLead = failed.orch.defaultAgentId();
  assert.ok(workerRun !== undefined && leadOfFailed !== undefined && failedLead !== null);
  const gaveUp = await workerRun.host.fail('做不了', undefined);
  assert.equal(gaveUp.ok, true);
  await settle();
  const gone = workerRun.job.taskId;
  const later = Object.values(failed.journal.view().tasks).find((task) => task.planItemId === 'later');
  assert.ok(later !== undefined);
  assert.equal(failed.journal.view().tasks[gone]?.status.value, 'failed');
  const failedHead = failed.journal.head();
  const noticesBefore = leadOfFailed.inputs.length;
  await failed.orch.cancelTask(gone, USER);
  await settle();
  const failedWritten = await events(failed.journal, failedHead + 1);
  assert.equal(only(failedWritten, 'task.cancelled').data.reason, 'user');
  assert.equal(failed.journal.view().tasks[gone]?.status.value, 'cancelled');
  assert.deepEqual(failed.journal.view().tasks[later.taskId]?.blockedBy.value, [gone]);
  const failedNotice = only(failedWritten, 'message.sent');
  assert.equal(failedNotice.data.to.kind === 'agent' ? failedNotice.data.to.agentId : undefined, failedLead);
  assert.deepEqual(leadOfFailed.inputs.slice(noticesBefore).map((input) => input.kind), ['message']);
});

test('取消子任务：进行中的、根任务、已经取消的都不写', async () => {
  const r = await rig(86, { agent: false });
  const agentId = await worker(r);
  const { rootId } = await confirmed(r, [item('up', agentId)]);
  const member = r.runtime.runs.find((run) => run.job.role === 'member');
  assert.ok(member !== undefined);
  const head = r.journal.head();
  await assert.rejects(() => r.orch.cancelTask(member.job.taskId, USER), (error: unknown) => error instanceof Error && error.message.includes('只有失败或停下的能取消'));
  await assert.rejects(() => r.orch.cancelTask(rootId, USER), (error: unknown) => error instanceof Error && error.message.includes('根任务'));
  await r.orch.stop({ kind: 'task', taskId: member.job.taskId }, USER);
  await settle();
  await r.orch.cancelTask(member.job.taskId, USER);
  await settle();
  await assert.rejects(() => r.orch.cancelTask(member.job.taskId, USER), (error: unknown) => error instanceof Error && error.message.includes('只有失败或停下的能取消'));
  const userCancels = (await events(r.journal, head + 1))
    .filter((e): e is EventEnvelope<'task.cancelled'> => e.type === 'task.cancelled')
    .filter((e) => e.data.reason === 'user');
  assert.equal(userCancels.length, 1);
});
