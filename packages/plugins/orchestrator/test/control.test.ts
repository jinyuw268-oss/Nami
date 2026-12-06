// Interference and restart (infragrance)04b Section 10, 13: Stop, suspend and continue, try again, resume completion after interruption.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { OrchestratorError } from '@product/contracts';
import { events, only, rig, settle, solo, types, USER } from './rig.js';

test('停整个任务：stop_requested → 委派取消并回传 → 根任务取消；做事循环收到 stop，审批按根任务作废', async () => {
  const r = await rig();
  const { taskId, run } = await solo(r);
  const head = r.journal.head();
  await r.orch.stop({ kind: 'root', rootTaskId: taskId }, USER);
  await settle();
  const written = await events(r.journal, head + 1);
  assert.deepEqual(types(written), ['intervention.stop_requested', 'assignment.cancelled', 'assignment.reported', 'task.cancelled']);
  assert.equal(only(written, 'assignment.cancelled').data.reason, 'stopped');
  assert.equal(only(written, 'task.cancelled').data.reason, 'stopped_root');
  assert.deepEqual(run.calls, ['stop:stopped']);
  assert.deepEqual(r.aborted, [{ sel: { rootTaskId: taskId }, reason: 'stopped' }]);
  assert.equal(r.journal.view().tasks[taskId]?.status.value, 'cancelled');
  await assert.rejects(r.orch.stop({ kind: 'root', rootTaskId: taskId }, USER), (e: OrchestratorError) => e.code === 'precondition_failed');
});

test('停这个 Agent：它的委派取消并回传，根任务停下等你处理；之后重试开新委派并继承上一任', async () => {
  const r = await rig();
  const { taskId, run } = await solo(r);
  const head = r.journal.head();
  await r.orch.stop({ kind: 'agent', agentId: r.agentId, rootTaskId: taskId }, USER);
  await settle();
  const written = await events(r.journal, head + 1);
  assert.deepEqual(types(written), ['intervention.stop_requested', 'assignment.cancelled', 'assignment.reported', 'task.stopped']);
  assert.equal(only(written, 'task.stopped').data.by, 'agent');
  assert.equal(r.journal.view().tasks[taskId]?.status.value, 'stopped');

  const before = r.journal.head();
  const append = r.journal.append.bind(r.journal);
  const batches: string[][] = [];
  r.journal.append = (drafts, opts) => append(typeof drafts === 'function' ? (first) => {
    const out = drafts(first);
    batches.push(out.map((d) => d.type));
    return out;
  } : (batches.push(drafts.map((d) => d.type)), drafts), opts);
  const retried = await r.orch.retry({ taskId }, USER);
  await settle();
  r.journal.append = append;
  assert.deepEqual(batches.filter((b) => !b.includes('assignment.started')), [['intervention.retry_requested', 'assignment.created']],
    'retry_requested 和新分派同一批写（Z-422），中间挂了也不会只剩一半');
  const after = await events(r.journal, before + 1);
  assert.deepEqual(types(after), ['intervention.retry_requested', 'assignment.created', 'assignment.started']);
  const created = only(after, 'assignment.created');
  assert.equal(created.data.assignmentId, retried);
  assert.equal(created.data.reason, 'retry');
  assert.equal(created.data.attempt, 2);
  assert.equal(created.data.inheritsFrom, run.job.assignmentId);
  assert.equal(created.data.trigger, only(after, 'intervention.retry_requested').seq);
  assert.equal(r.runtime.runs.length, 2);
  assert.equal(r.journal.view().tasks[taskId]?.status.value, 'running');
});

test('重试只对失败或停下的根任务；进行中的报 task.invalid_state', async () => {
  const r = await rig();
  const { taskId } = await solo(r);
  await assert.rejects(r.orch.retry({ taskId }, USER), (e: OrchestratorError) => e.domain === 'task.invalid_state');
});

test('暂停与继续：task.paused(user) 让循环停在两步之间、审批按暂停作废；继续写 resume_requested、task.resumed，再续上委派', async () => {
  const r = await rig();
  const { taskId, run } = await solo(r);
  await r.orch.pause(taskId, USER);
  assert.deepEqual(run.calls, ['pause:user']);
  assert.deepEqual(r.aborted, [{ sel: { rootTaskId: taskId }, reason: 'paused' }]);
  assert.equal(r.journal.view().tasks[taskId]?.root?.paused.value, 'user');
  const head = r.journal.head();
  await r.orch.resume(taskId, USER);
  await settle();
  const written = await events(r.journal, head + 1);
  assert.deepEqual(types(written), ['intervention.resume_requested', 'task.resumed', 'assignment.resumed']);
  assert.equal(only(written, 'assignment.resumed').data.after, 'paused');
  assert.deepEqual(run.calls, ['pause:user', 'resume']);
  assert.equal(r.runtime.runs.length, 1);
  await assert.rejects(r.orch.resume(taskId, USER), (e: OrchestratorError) => e.domain === 'task.invalid_state');
});

test('重启：recover 补写委派中断、根任务暂停；继续后以 job.resume 重新启动', async () => {
  const r = await rig();
  const { taskId, run } = await solo(r);
  const drafts = await r.orch.recoverDrafts();
  assert.deepEqual(drafts.map((d) => d.type), ['task.paused', 'assignment.interrupted']);
  await r.journal.append(drafts);
  run.end('interrupted');
  await settle();
  assert.equal(r.journal.view().tasks[taskId]?.root?.paused.value, 'interrupted');
  const head = r.journal.head();
  await r.orch.resume(taskId, USER);
  await settle();
  const written = await events(r.journal, head + 1);
  assert.deepEqual(types(written), ['intervention.resume_requested', 'task.resumed', 'assignment.resumed']);
  assert.equal(only(written, 'assignment.resumed').data.after, 'interrupted');
  assert.equal(r.runtime.runs.length, 2);
  assert.deepEqual(r.runtime.last().job.resume, { after: 'interrupted' });
});

test('正常退出：停掉进行中的循环，补写同样的中断和暂停', async () => {
  const r = await rig();
  const { taskId, run } = await solo(r);
  const head = r.journal.head();
  await r.orch.shutdown();
  assert.deepEqual(run.calls, ['stop:service_stopping']);
  assert.deepEqual(types(await events(r.journal, head + 1)), ['task.paused', 'assignment.interrupted']);
  assert.equal(r.journal.view().assignments[run.job.assignmentId]?.status.value, 'interrupted');
  assert.equal(r.journal.view().tasks[taskId]?.status.value, 'paused');
});
