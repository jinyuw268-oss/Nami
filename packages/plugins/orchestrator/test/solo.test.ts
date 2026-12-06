// Separately (single)04b Section 2.2, 6.2, 6.5, P1-18: Start work, deliver, give up, and fail in the loop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { OrchestratorError } from '@product/contracts';
import { events, idOf, only, rig, settle, solo, toolStarted, types, USER, wrote } from './rig.js';

test('开工：同一批写 task.created、开工预算、assignment.created，随后拿席位启动做事循环', async () => {
  const r = await rig();
  const head = r.journal.head();
  const taskId = r.ids.next('tsk');
  const returned = await r.orch.createRootTask({
    taskId, request: '把 README 翻成英文', workspace: r.workspace, mode: { kind: 'solo', agentId: r.agentId },
    budget: { limitMicros: 5_000_000, currency: 'CNY' },
  }, USER);
  await settle();
  assert.equal(returned, taskId);
  const written = await events(r.journal, head + 1);
  assert.deepEqual(types(written), ['task.created', 'usage.budget_set', 'assignment.created', 'assignment.started']);
  assert.equal(written[0]?.ts, written[2]?.ts, '开工三条是同一批');
  const created = only(written, 'task.created').data;
  assert.equal(created.parentId, null);
  assert.equal(created.start, 'solo');
  assert.equal(created.leadAgentId, r.agentId);
  assert.equal(created.maxParallel, 4);
  const asg = only(written, 'assignment.created').data;
  assert.equal(asg.reason, 'initial');
  assert.equal(asg.purpose, 'work');
  assert.deepEqual(asg.requester, { kind: 'user' });
  assert.equal(only(written, 'usage.budget_set').data.rootTaskId, taskId);
  const job = r.runtime.last().job;
  assert.equal(job.role, 'solo');
  assert.equal(job.assignmentId, asg.assignmentId);
  assert.equal(job.workspace, r.workspace);
  assert.equal(job.agent.agentId, r.agentId);
  assert.deepEqual(r.orch.listUsedWorkspaces(), [{ path: r.workspace, lastUsedAt: written[0]?.ts, lastRootTaskId: taskId, rootTaskCount: 1 }]);
});

test('开工：不设上限不写预算；同一个 taskId 再来一次报 task.already_exists；按模板仍未开放', async () => {
  const r = await rig();
  const taskId = r.ids.next('tsk');
  const input = { taskId, request: '查一下', workspace: r.workspace, mode: { kind: 'solo' as const, agentId: r.agentId }, budget: 'unlimited' as const };
  await r.orch.createRootTask(input, USER);
  assert.ok(!types(await events(r.journal)).includes('usage.budget_set'));
  await assert.rejects(r.orch.createRootTask(input, USER), (e: OrchestratorError) => e.domain === 'task.already_exists' && e.code === 'precondition_failed');
  await assert.rejects(
    r.orch.createRootTask({ ...input, taskId: r.ids.next('tsk'), mode: { kind: 'template', templateId: 'tmp_01ARYZ6S41TSV4RRFFQ69G5FAV' } }, USER),
    (e: OrchestratorError) => e.code === 'invalid',
  );
});

test('交付：核对文件后同一批写产出、完成、回传、根任务完成、交付消息；根任务的完成由 deliver 那次调用引起', async () => {
  const r = await rig();
  const { taskId, run } = await solo(r);
  const writeId = await wrote(r, run.job, 'README.en.md', 'hello');
  const deliverId = await toolStarted(r, run.job, 'deliver');
  const startedSeq = r.journal.head();
  const head = r.journal.head();
  const result = await run.host.deliver('翻好了', [{ kind: 'file', path: 'README.en.md' }]);
  assert.equal(result.ok, true, result.problems?.join('；') ?? result.text);
  const written = await events(r.journal, head + 1);
  assert.deepEqual(types(written), ['artifact.recorded', 'assignment.completed', 'assignment.reported', 'task.completed', 'message.sent']);
  const artifact = only(written, 'artifact.recorded').data;
  assert.equal(artifact.kind, 'file');
  assert.equal(artifact.producedBy, writeId);
  assert.deepEqual(artifact.writes, [writeId]);
  assert.equal(artifact.size, 5);
  assert.equal(artifact.blob?.name, 'README.en.md', '留存副本带文件名（Z-408）');
  assert.equal(only(written, 'assignment.completed').data.via, 'deliver');
  assert.deepEqual(only(written, 'assignment.reported').data.to, { kind: 'user' });
  const done = only(written, 'task.completed');
  assert.equal(done.cause, startedSeq, `cause 指向 deliver（${deliverId}）的 tool.call_started`);
  assert.deepEqual(done.data.artifacts, [artifact.artifactId]);
  const message = only(written, 'message.sent').data;
  assert.deepEqual(message.to, { kind: 'user' });
  assert.deepEqual(message.attachments, [artifact.artifactId]);
  assert.equal(r.journal.view().tasks[taskId]?.status.value, 'completed');
  run.end('completed');
  await settle();
  assert.equal(r.runtime.runs.length, 1, '完成后不再派活');
});

test('交付：声明的文件不存在、不是这次写的、在工作文件夹外，核对不过，一条也不写', async () => {
  const r = await rig();
  const { run } = await solo(r);
  await toolStarted(r, run.job, 'deliver');
  const head = r.journal.head();
  const missing = await run.host.deliver('好了', [{ kind: 'file', path: 'nope.md' }, { kind: 'file', path: '../outside.md' }]);
  assert.equal(missing.ok, false);
  assert.equal(missing.problems?.length, 2);
  assert.equal(r.journal.head(), head);
});

test('交付：核对连续 3 次不过，委派以 verification 失败；另一次委派重新数', async () => {
  const r = await rig();
  const { taskId, run } = await solo(r);
  const miss = (): Promise<{ ok: boolean; problems?: string[] }> => run.host.deliver('好了', [{ kind: 'file', path: 'nope.md' }]);
  const head = r.journal.head();
  const first = await miss();
  const second = await miss();
  assert.equal(first.ok, false);
  assert.equal(second.ok, false);
  assert.ok((first.problems?.length ?? 0) > 0);
  assert.equal(r.journal.head(), head, '前两次核对不过，除工具调用外不写事件');
  const third = await miss();
  assert.equal(third.ok, false);
  assert.ok((third.problems?.length ?? 0) > 0, '第 3 次仍把问题退回');
  const written = await events(r.journal, head + 1);
  assert.deepEqual(types(written), ['assignment.failed', 'task.failed', 'assignment.reported']);
  const failed = only(written, 'assignment.failed');
  assert.equal(failed.data.error.kind, 'verification');
  assert.equal(failed.data.error.message, '交付核对连续 3 次没有通过');
  assert.deepEqual(failed.actor, { kind: 'system', module: 'orchestrator' });
  assert.equal(only(written, 'assignment.reported').data.outcome, 'failed');
  assert.equal(r.journal.view().tasks[taskId]?.status.value, 'failed');

  const again = await solo(r, '再交一次');
  const once = await again.run.host.deliver('好了', [{ kind: 'file', path: 'nope.md' }]);
  assert.equal(once.ok, false);
  assert.notEqual(r.journal.view().tasks[again.taskId]?.status.value, 'failed', '另一次委派的第 1 次不过还不失败');
});

test('放弃：fail 同一批写 assignment.failed、task.failed、回传；理由作为模型写的文字整体转交', async () => {
  const r = await rig();
  const { taskId, run } = await solo(r);
  await toolStarted(r, run.job, 'fail');
  const head = r.journal.head();
  const result = await run.host.fail('权限不够', '试了三次');
  assert.equal(result.ok, true);
  const written = await events(r.journal, head + 1);
  assert.deepEqual(types(written), ['assignment.failed', 'task.failed', 'assignment.reported']);
  const error = only(written, 'assignment.failed').data.error;
  assert.equal(error.kind, 'gave_up');
  assert.deepEqual(error.detail, { modelText: '权限不够' });
  assert.equal(only(written, 'assignment.reported').data.outcome, 'failed');
  assert.equal(r.journal.view().tasks[taskId]?.status.value, 'failed');
});

test('做事循环判出的失败（done 带 error）照写失败三条；没带 error 的按 internal 写', async () => {
  const r = await rig();
  const { run } = await solo(r);
  const head = r.journal.head();
  run.end('failed', { kind: 'step_limit', message: '超过上限' });
  await settle();
  const written = await events(r.journal, head + 1);
  assert.deepEqual(types(written), ['assignment.failed', 'task.failed', 'assignment.reported']);
  assert.equal(only(written, 'assignment.failed').data.error.kind, 'step_limit');
  assert.equal(idOf(written[0] ?? assert.fail()), run.job.assignmentId);

  const other = await rig(5);
  const second = await solo(other);
  const before = other.journal.head();
  second.run.end('failed');
  await settle();
  assert.equal(only(await events(other.journal, before + 1), 'assignment.failed').data.error.kind, 'internal');
});
