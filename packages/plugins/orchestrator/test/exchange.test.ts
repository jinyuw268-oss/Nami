// Questions, answers, messages, corrections.04b Section 7,10.1: Writes what, runs or waits to be told what.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { OrchestratorError } from '@product/contracts';
import type { MessageId } from '@product/protocol';
import { events, only, rig, settle, solo, USER, waiting } from './rig.js';

test('提问：问用户写 message.sent（question，route user），交回“等这条的回答”；不在团队的收件人拒绝', async () => {
  const r = await rig();
  const { run } = await solo(r);
  const head = r.journal.head();
  const result = await run.host.ask('user', '用哪种英文', '美式还是英式？');
  assert.equal(result.ok, true, result.text);
  const sent = only(await events(r.journal, head + 1), 'message.sent');
  assert.equal(sent.scope.assignmentId, run.job.assignmentId);
  assert.deepEqual(sent.data.from, { kind: 'agent', agentId: r.agentId });
  assert.deepEqual(sent.data.to, { kind: 'user' });
  assert.equal(sent.data.kind, 'question');
  assert.equal(sent.data.route, 'user');
  assert.deepEqual(sent.data.body, { modelText: '美式还是英式？' });
  assert.equal(sent.data.deadline, undefined, '问你的不带期限（C-97）');
  assert.deepEqual(result.yield, { on: { kind: 'reply', messageId: sent.data.messageId, fromAgentId: 'user' } });
  const other = r.ids.next('agt');
  const refused = await run.host.ask(other, '问问', '你看呢？');
  assert.equal(refused.ok, false);
  assert.match(refused.text, /不在本任务的团队/);
  assert.equal(r.journal.head(), head + 1, '问不了的一条也不写');
});

test('回答：写 message.sent（answer，from user），提问变 answered；在等的委派 route 是 wake 并被告知；再答报 message.question_closed', async () => {
  const r = await rig();
  const { run } = await solo(r);
  const asked = await run.host.ask('user', '用哪种英文', '美式还是英式？');
  const on = asked.yield?.on;
  assert.ok(on?.kind === 'reply');
  await waiting(r, run.job, on);
  const messageId = r.ids.next('msg');
  const returned = await r.orch.answer({ messageId, inReplyTo: on.messageId, body: '美式' }, USER);
  assert.equal(returned, messageId);
  const answer = r.journal.view().messages[messageId];
  assert.equal(answer?.kind, 'answer');
  assert.deepEqual(answer.from, { kind: 'user' });
  assert.deepEqual(answer.to, { kind: 'agent', agentId: r.agentId });
  assert.equal(answer.route, 'wake');
  assert.equal(answer.inReplyTo, on.messageId);
  assert.equal(r.journal.view().messages[on.messageId]?.status.value, 'answered');
  assert.deepEqual(run.inputs, [{ kind: 'message', messageId }]);
  await assert.rejects(
    r.orch.answer({ messageId: r.ids.next('msg'), inReplyTo: on.messageId, body: '还是英式吧' }, USER),
    (e: OrchestratorError) => e.code === 'precondition_failed' && e.domain === 'message.question_closed',
  );
  await assert.rejects(r.orch.answer({ messageId: r.ids.next('msg'), inReplyTo: 'msg_nope' as MessageId, body: '嗯' }, USER), (e: OrchestratorError) => e.code === 'not_found');
});

test('作废：提问方的委派先结束了（停止），提问变 voided，之后再答报 message.question_closed（Z-385、Z-389）', async () => {
  const r = await rig();
  const { taskId, run } = await solo(r);
  const asked = await run.host.ask('user', '用哪种英文', '美式还是英式？');
  const on = asked.yield?.on;
  assert.ok(on?.kind === 'reply');
  await waiting(r, run.job, on);
  await r.orch.stop({ kind: 'root', rootTaskId: taskId }, USER);
  await settle();
  assert.equal(r.journal.view().messages[on.messageId]?.status.value, 'voided');
  await assert.rejects(
    r.orch.answer({ messageId: r.ids.next('msg'), inReplyTo: on.messageId, body: '美式' }, USER),
    (e: OrchestratorError) => e.code === 'precondition_failed' && e.domain === 'message.question_closed',
  );
});

test('纠偏：不指定目标时给它占着席位的委派，写 intervention.instruction_added 并告知做事循环；手上没活的拒绝', async () => {
  const r = await rig();
  const { run } = await solo(r);
  const seq = await r.orch.addInstruction({ agentId: r.agentId, text: '标题别翻' }, USER);
  const added = only((await events(r.journal, seq)).slice(0, 1), 'intervention.instruction_added');
  assert.deepEqual(added.data.target, { assignmentId: run.job.assignmentId });
  assert.equal(added.data.urgent, false);
  assert.equal(added.data.text, '标题别翻');
  assert.equal(added.scope.assignmentId, run.job.assignmentId);
  assert.deepEqual(run.inputs, [{ kind: 'instruction', seq }]);
  const idle = await rig(5);
  await assert.rejects(
    idle.orch.addInstruction({ agentId: idle.agentId, text: '标题别翻' }, USER),
    (e: OrchestratorError) => e.code === 'precondition_failed' && e.domain === 'task.invalid_state',
  );
});

test('消息：发给用户的写 message.sent（chat，route user），不等；reply 没有对应的提问如实说', async () => {
  const r = await rig();
  const { run } = await solo(r);
  const head = r.journal.head();
  const result = await run.host.sendMessage('user', '进度', '翻到第二节了');
  assert.equal(result.ok, true, result.text);
  assert.equal(result.yield, undefined);
  const sent = only(await events(r.journal, head + 1), 'message.sent').data;
  assert.equal(sent.kind, 'chat');
  assert.equal(sent.route, 'user');
  const replied = await run.host.reply('msg_nope' as MessageId, '回答', '好');
  assert.equal(replied.ok, false);
  assert.equal(r.journal.head(), head + 1);
});
