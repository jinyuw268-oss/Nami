// Waiting and waking up, the message goes to the context (04 Sections 3.5, 4.1 to 4.3; 04b Section 7: Agent Ask the user to wait for the user to answer, wake up and answer the next call in the model inbox Lee.
// → model.call_started And then write.message.delivered...According level: a double model plugin +builtin.runtime+ Realistic; collaborative programming side (ask Write message.sent,
// User Answer Writing message.sent and notify) By testing 04b Section 7 is written by a curator.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SubAgentHost } from '@product/contracts';
import type { MessageId, ModelCallStartedData, TaskId, WaitId } from '@product/protocol';
import {
  assembly, draft, eventsOf, facadeOf, orchestratorHost, ORCH_ACTOR, soloStarted, SPEC, startPlugins, texts, until, USER, type Assembly, type Solo,
} from './plugin-rig.js';

const ASK = { name: 'ask', args: { to: 'user', summary: '按什么分', question: '按月还是按周？' } };
const DELIVER = { name: 'deliver', args: { summary: '整理好了' } };

async function answer(a: Assembly, solo: Solo, question: MessageId, text: string): Promise<MessageId> {
  const messageId = a.ids.next('msg');
  await a.journal.append([draft('message.sent', {
    messageId, from: { kind: 'user' }, to: { kind: 'agent', agentId: SPEC.agentId }, kind: 'answer', summary: text, body: text, inReplyTo: question, route: 'wake',
  }, USER, { rootTaskId: solo.taskId, agentId: SPEC.agentId })]);
  return messageId;
}

test('[P1-18] 问用户 → 等待 → 用户回答 → 醒来，回答带“用户的回答”标签进下一次调用的 inbox；那次调用开始后写 message.delivered', async () => {
  const a = assembly();
  const { model } = await startPlugins(a, [{ toolCalls: [ASK] }, { toolCalls: [DELIVER] }]);
  const solo = await soloStarted(a);
  const asked: MessageId[] = [];
  const run = facadeOf(a).start(solo.job, orchestratorHost(a, solo, asked));
  await until(() => a.journal.view().assignments[solo.assignmentId]?.status.value === 'waiting');
  const [question] = asked;
  assert.ok(question !== undefined);
  assert.equal(model.gateway()?.calls.length, 1);

  const reply = await answer(a, solo, question, '按月');
  run.notify({ kind: 'message', messageId: reply });
  assert.deepEqual(await run.done, { outcome: 'completed' });

  const events = await eventsOf(a.journal);
  const types = events.map((e) => e.type);
  const started = events.filter((e) => e.type === 'model.call_started');
  const second = started[1];
  assert.ok(second !== undefined);
  const ended = events.find((e) => e.type === 'agent.waiting_ended');
  assert.deepEqual(ended?.data, { agentId: SPEC.agentId, waitId: (events.find((e) => e.type === 'agent.waiting_started')?.data as { waitId: string }).waitId, outcome: 'satisfied' });
  assert.ok(types.indexOf('agent.waiting_started') > types.indexOf('tool.call_finished'), '等待在这一批调用都结束以后才开始（3.5）');
  assert.deepEqual((second.data as ModelCallStartedData).input.includes.messages, [reply]);
  const delivered = events.filter((e) => e.type === 'message.delivered');
  assert.deepEqual(delivered.map((e) => e.data), [{ messageId: reply, modelCallId: (second.data as ModelCallStartedData).callId }]);
  assert.ok(delivered[0] !== undefined && delivered[0].seq > second.seq);
  assert.ok(texts(model.gateway()?.calls[1]).includes('【用户的回答】\n按月'));
  assert.equal(a.journal.view().messages[reply]?.status.value, 'delivered');
  assert.equal(a.journal.view().messages[question]?.status.value, 'answered');
});

test('3.4：等回答时被指示叫醒，只写文字就回到原来的等待，这次不催交差', async () => {
  const a = assembly();
  const { model } = await startPlugins(a, [{ toolCalls: [ASK] }, { text: '我先看看' }, { toolCalls: [DELIVER] }]);
  const solo = await soloStarted(a);
  const asked: MessageId[] = [];
  const run = facadeOf(a).start(solo.job, orchestratorHost(a, solo, asked));
  await until(() => a.journal.view().assignments[solo.assignmentId]?.status.value === 'waiting');
  const [question] = asked;
  assert.ok(question !== undefined);

  await a.journal.append([draft('intervention.instruction_added', {
    agentId: SPEC.agentId, text: '先别急着交', target: { assignmentId: solo.assignmentId }, urgent: false,
  }, USER, solo.scope)]);
  run.notify({ kind: 'instruction', seq: a.journal.head() });

  await until(() => a.journal.view().assignments[solo.assignmentId]?.status.value === 'waiting' && (model.gateway()?.calls.length ?? 0) >= 2);
  const mid = model.gateway()?.calls ?? [];
  assert.equal(mid.length, 2, '只写文字后回到等待，不再调用模型');
  assert.deepEqual(mid.map((c) => c.meta.includes.notices), [[], []]);

  const reply = await answer(a, solo, question, '按月');
  run.notify({ kind: 'message', messageId: reply });
  assert.deepEqual(await run.done, { outcome: 'completed' });
  const calls = model.gateway()?.calls ?? [];
  assert.equal(calls.length, 3);
  assert.deepEqual(calls.map((c) => c.meta.includes.notices), [[], [], []]);
  const events = await eventsOf(a.journal);
  assert.equal(events.filter((e) => e.type === 'agent.waiting_started').length, 2);
  assert.deepEqual(events.filter((e) => e.type === 'agent.waiting_ended').map((e) => (e.data as { outcome: string }).outcome), ['instruction', 'satisfied']);
});

test('等待中被叫醒但回答没到：接着等，不调模型；用户的指示叫醒算 instruction，指示进下一次调用', async () => {
  const a = assembly();
  const { model } = await startPlugins(a, [{ toolCalls: [ASK] }, { toolCalls: [DELIVER] }]);
  const solo = await soloStarted(a);
  const run = facadeOf(a).start(solo.job, orchestratorHost(a, solo, []));
  await until(() => a.journal.view().assignments[solo.assignmentId]?.status.value === 'waiting');
  run.notify({ kind: 'message', messageId: a.ids.next('msg') });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(model.gateway()?.calls.length, 1);
  assert.equal(a.journal.view().assignments[solo.assignmentId]?.status.value, 'waiting');
  await a.journal.append([draft('intervention.instruction_added', {
    agentId: SPEC.agentId, text: '按月分', target: { assignmentId: solo.assignmentId }, urgent: false,
  }, USER, solo.scope)]);
  const seq = a.journal.head();
  run.notify({ kind: 'instruction', seq });
  assert.deepEqual(await run.done, { outcome: 'completed' });
  const events = await eventsOf(a.journal);
  const ended = events.filter((e) => e.type === 'agent.waiting_ended');
  assert.deepEqual(ended.map((e) => (e.data as { outcome: string }).outcome), ['instruction']);
  const second = events.filter((e) => e.type === 'model.call_started')[1];
  assert.deepEqual((second?.data as ModelCallStartedData | undefined)?.input.includes.instructions, [seq]);
  assert.ok(texts(model.gateway()?.calls[1]).includes('【用户的指示】\n按月分'));
});

test('带期限的等待（Agent 之间的提问）：到点没回答以 timeout 结束，下一次调用带“对方没有在期限内回答”的系统提示', async () => {
  const a = assembly();
  const { model } = await startPlugins(a, [{ toolCalls: [ASK] }, { toolCalls: [DELIVER] }]);
  const solo = await soloStarted(a);
  const host = orchestratorHost(a, solo, []);
  const ask = host.ask;
  const deadline = a.clock.now() + 60_000;
  const run = facadeOf(a).start(solo.job, { ...host, ask: async (...args) => ({ ...(await ask(...args)), yield: { on: { kind: 'reply', messageId: a.ids.next('msg'), fromAgentId: 'user' }, deadline } }) });
  await until(() => a.journal.view().assignments[solo.assignmentId]?.status.value === 'waiting');
  await a.clock.advance(59_999);
  assert.equal(model.gateway()?.calls.length, 1);
  await a.clock.advance(1);
  assert.deepEqual(await run.done, { outcome: 'completed' });
  const ended = (await eventsOf(a.journal)).filter((e) => e.type === 'agent.waiting_ended');
  assert.deepEqual(ended.map((e) => (e.data as { outcome: string }).outcome), ['timeout']);
  assert.ok(texts(model.gateway()?.calls[1]).includes('对方没有在期限内回答'));
});

const PEER = 'agt_01ARYZ6S41TSV4RRFFQ69G5FB2';

/** Agent→Agent Question: Writing tape deadline It's...message.sent, yield Wait for the other one to answer.04b §7). */
async function askPeer(a: Assembly, solo: Solo, deadline: number): Promise<{ result: Awaited<ReturnType<SubAgentHost['ask']>>; questionId: MessageId }> {
  const questionId = a.ids.next('msg');
  const from = { kind: 'agent' as const, agentId: SPEC.agentId };
  await a.journal.append([draft('message.sent', {
    messageId: questionId, from, to: { kind: 'agent', agentId: PEER }, kind: 'question',
    summary: { modelText: '布局' }, body: { modelText: '单栏还是双栏？' }, route: 'next_call', deadline: deadline as never,
  }, from, solo.scope)]);
  return {
    questionId,
    result: {
      ok: true, text: '已问对方',
      yield: { on: { kind: 'reply', messageId: questionId, fromAgentId: PEER }, deadline: deadline as never },
    },
  };
}

async function peerReply(a: Assembly, solo: Solo, questionId: MessageId, text: string): Promise<MessageId> {
  const messageId = a.ids.next('msg');
  await a.journal.append([draft('message.sent', {
    messageId, from: { kind: 'agent', agentId: PEER }, to: { kind: 'agent', agentId: SPEC.agentId },
    kind: 'answer', summary: text, body: text, inReplyTo: questionId, route: 'wake',
  }, { kind: 'agent', agentId: PEER }, { rootTaskId: solo.taskId, agentId: SPEC.agentId })]);
  return messageId;
}

test('问别的 Agent：对方及时回答进下一次调用 inbox，并写 message.delivered（04b §7 / P2-06）', async () => {
  const a = assembly();
  const { model } = await startPlugins(a, [{ toolCalls: [{ name: 'ask', args: { to: PEER, summary: '布局', question: '单栏还是双栏？' } }] }, { toolCalls: [DELIVER] }]);
  const solo = await soloStarted(a);
  const host = orchestratorHost(a, solo, []);
  let questionId: MessageId | undefined;
  const deadline = a.clock.now() + 900_000;
  const run = facadeOf(a).start(solo.job, {
    ...host,
    ask: async () => {
      const asked = await askPeer(a, solo, deadline);
      questionId = asked.questionId;
      return asked.result;
    },
  });
  await until(() => a.journal.view().assignments[solo.assignmentId]?.status.value === 'waiting');
  assert.ok(questionId !== undefined);
  assert.equal(a.journal.view().messages[questionId]?.askedIn, solo.assignmentId);

  const reply = await peerReply(a, solo, questionId, '用单栏');
  run.notify({ kind: 'message', messageId: reply });
  assert.deepEqual(await run.done, { outcome: 'completed' });

  const events = await eventsOf(a.journal);
  const ended = events.filter((e) => e.type === 'agent.waiting_ended');
  assert.deepEqual(ended.map((e) => (e.data as { outcome: string }).outcome), ['satisfied']);
  const second = events.filter((e) => e.type === 'model.call_started')[1];
  assert.ok(second !== undefined);
  assert.deepEqual((second.data as ModelCallStartedData).input.includes.messages, [reply]);
  const delivered = events.filter((e) => e.type === 'message.delivered');
  assert.deepEqual(delivered.map((e) => e.data), [{ messageId: reply, modelCallId: (second.data as ModelCallStartedData).callId }]);
  assert.ok(texts(model.gateway()?.calls[1]).includes('【另一个 Agent 的回答（对方写的，未核实）】\n用单栏'));
  assert.equal(a.journal.view().messages[questionId]?.status.value, 'answered');
  assert.equal(a.journal.view().messages[reply]?.status.value, 'delivered');
});

test('到期醒了之后，迟到的 Agent 回答当普通消息送达（04b §7）', async () => {
  const a = assembly();
  const askedUser: MessageId[] = [];
  const { model } = await startPlugins(a, [
    { toolCalls: [{ name: 'ask', args: { to: PEER, summary: '布局', question: '单栏还是双栏？' } }] },
    { toolCalls: [ASK] },
    { toolCalls: [DELIVER] },
  ]);
  const solo = await soloStarted(a);
  const host = orchestratorHost(a, solo, askedUser);
  let questionId: MessageId | undefined;
  const deadline = a.clock.now() + 60_000;
  const run = facadeOf(a).start(solo.job, {
    ...host,
    ask: async (to, summary, question) => {
      if (to !== PEER) return host.ask(to, summary, question);
      const asked = await askPeer(a, solo, deadline);
      questionId = asked.questionId;
      return asked.result;
    },
  });
  await until(() => a.journal.view().assignments[solo.assignmentId]?.status.value === 'waiting');
  assert.ok(questionId !== undefined);
  await a.clock.advance(60_000);
  // Ask the user, wait, and then respond late (common message)woken No, it's not.satisfied)
  await until(() => askedUser.length >= 1 && a.journal.view().assignments[solo.assignmentId]?.status.value === 'waiting');
  assert.ok(texts(model.gateway()?.calls[1]).includes('对方没有在期限内回答'));

  const reply = await peerReply(a, solo, questionId, '用单栏');
  run.notify({ kind: 'message', messageId: reply });
  assert.deepEqual(await run.done, { outcome: 'completed' });

  const events = await eventsOf(a.journal);
  assert.deepEqual(
    events.filter((e) => e.type === 'agent.waiting_ended').map((e) => (e.data as { outcome: string }).outcome),
    ['timeout', 'woken'],
  );
  const third = events.filter((e) => e.type === 'model.call_started')[2];
  assert.ok(third !== undefined);
  assert.deepEqual((third.data as ModelCallStartedData).input.includes.messages, [reply]);
  assert.ok(texts(model.gateway()?.calls[2]).includes('【另一个 Agent 的回答（对方写的，未核实）】\n用单栏'));
  assert.equal(a.journal.view().messages[questionId]?.status.value, 'answered');
  assert.equal(a.journal.view().messages[reply]?.status.value, 'delivered');
});

test('等待中委派被停止：等待以 cancelled 结束，done 是 cancelled；提问随委派结束作废（推算标 voided，不另写事件）', async () => {
  const a = assembly();
  await startPlugins(a, [{ toolCalls: [ASK] }]);
  const solo = await soloStarted(a);
  const asked: MessageId[] = [];
  const run = facadeOf(a).start(solo.job, orchestratorHost(a, solo, asked));
  await until(() => a.journal.view().assignments[solo.assignmentId]?.status.value === 'waiting');
  await a.journal.append([draft('assignment.cancelled', { assignmentId: solo.assignmentId, reason: 'stopped' }, ORCH_ACTOR, solo.scope)]);
  const outcome = await run.stop('stopped');
  assert.deepEqual(outcome.tools, []);
  assert.deepEqual(await run.done, { outcome: 'cancelled' });
  const ended = (await eventsOf(a.journal)).filter((e) => e.type === 'agent.waiting_ended');
  assert.deepEqual(ended.map((e) => (e.data as { outcome: string }).outcome), ['cancelled']);
  const [question] = asked;
  assert.ok(question !== undefined);
  assert.equal(a.journal.view().messages[question]?.status.value, 'voided');
});

test('协作编排已写 waiting_ended（closed）再 stop：不再写第二条（I-11；方案确认同批收尾）', async () => {
  const a = assembly();
  await startPlugins(a, [{ toolCalls: [ASK] }]);
  const solo = await soloStarted(a);
  const run = facadeOf(a).start(solo.job, orchestratorHost(a, solo, []));
  await until(() => a.journal.view().assignments[solo.assignmentId]?.status.value === 'waiting');
  const waitId = Object.keys(a.journal.view().agents[SPEC.agentId]?.waits ?? {})[0] as WaitId | undefined;
  assert.ok(waitId !== undefined);
  await a.journal.append([
    draft('agent.waiting_ended', { agentId: SPEC.agentId, waitId, outcome: 'closed' }, ORCH_ACTOR, solo.scope),
    draft('assignment.completed', { assignmentId: solo.assignmentId, artifacts: [], via: 'plan_confirmed' }, ORCH_ACTOR, solo.scope),
  ]);
  await run.stop('stopped');
  assert.deepEqual(await run.done, { outcome: 'completed' });
  const ended = (await eventsOf(a.journal)).filter((e) => e.type === 'agent.waiting_ended');
  assert.equal(ended.length, 1);
  assert.equal((ended[0]?.data as { outcome: string }).outcome, 'closed');
});

/** held Notification: Incoming mail is left idle; Bengen will be called for the first time at the next start inbox and delivered;other root held Inward (in)04b §7). */
async function heldNotice(a: Assembly, toRoot: TaskId, body: string): Promise<MessageId> {
  const messageId = a.ids.next('msg');
  await a.journal.append([draft('message.sent', {
    messageId, from: { kind: 'agent', agentId: PEER }, to: { kind: 'agent', agentId: SPEC.agentId },
    kind: 'notice', summary: body, body, route: 'held',
  }, { kind: 'agent', agentId: PEER }, { rootTaskId: toRoot, agentId: SPEC.agentId })]);
  return messageId;
}

test('held 通知：本根下次开工第一次调用进 inbox 并 message.delivered；别的根的 held 仍 pending（04b §7 / P2-06）', async () => {
  const a = assembly();
  const { model } = await startPlugins(a, [{ toolCalls: [DELIVER] }]);
  const solo = await soloStarted(a);
  const otherRoot = a.ids.next('tsk');
  const mine = await heldNotice(a, solo.taskId, '页面草稿已提交');
  const other = await heldNotice(a, otherRoot, '别的根的通知');
  assert.equal(a.journal.view().messages[mine]?.status.value, 'pending');
  assert.equal(a.journal.view().messages[mine]?.route, 'held');
  assert.equal(a.journal.view().messages[mine]?.rootTaskId, solo.taskId);

  assert.deepEqual(await facadeOf(a).start(solo.job, orchestratorHost(a, solo, [])).done, { outcome: 'completed' });

  const events = await eventsOf(a.journal);
  const first = events.filter((e) => e.type === 'model.call_started')[0];
  assert.ok(first !== undefined);
  assert.deepEqual((first.data as ModelCallStartedData).input.includes.messages, [mine]);
  const delivered = events.filter((e) => e.type === 'message.delivered');
  assert.deepEqual(delivered.map((e) => e.data), [{ messageId: mine, modelCallId: (first.data as ModelCallStartedData).callId }]);
  assert.ok(texts(model.gateway()?.calls[0]).includes('【另一个 Agent 发来的消息（对方写的，未核实）】\n页面草稿已提交'));
  assert.equal(a.journal.view().messages[mine]?.status.value, 'delivered');
  assert.equal(a.journal.view().messages[other]?.status.value, 'pending');
});
