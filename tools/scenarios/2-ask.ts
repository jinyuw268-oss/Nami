// Scene 2-ask (12 P2-06; 04b Section 7: Members ask the supervisor and receive answers; notify idle teammates held After the root, calculate undelivered.
import type { AgentId, EventEnvelope, MessageId, PlanId, TaskId } from '@product/protocol';
import { createWorldProjection } from '@product/projection';
import { SeededIds } from '@product/testkit';
import { startAdhoc, stopRoot, waitProposed } from './2-plan.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const ASK_SCRIPT = '2-ask';
export const ASK_REQUEST = '写甲乙；甲先问主管布局再通知乙';
export const ASK_ANSWER_SUMMARY = '用单栏';
export const ASK_ANSWER_BODY = '用单栏布局';

export { startAdhoc, stopRoot, waitProposed };

export async function confirmFirst(s: Scenario, planId: PlanId): Promise<void> {
  await s.orchestrator().confirmPlan(planId, 1, USER);
}

/** Submission itemId → taskId. */
export function childTasks(events: readonly EventEnvelope[], rootTaskId: TaskId): Record<'a' | 'b', TaskId> {
  const found: Partial<Record<'a' | 'b', TaskId>> = {};
  for (const e of events) {
    if (!isEvent(e, 'task.created') || e.data.parentId !== rootTaskId) continue;
    const item = 'planItemId' in e.data ? e.data.planItemId : undefined;
    if (item === 'a' || item === 'b') found[item] = e.data.taskId;
  }
  if (found.a === undefined || found.b === undefined) {
    throw new Error(`缺子任务：a=${found.a ?? '?'} b=${found.b ?? '?'}`);
  }
  return { a: found.a, b: found.b };
}

/** held Notices have been written (the B is still idle, so A is not complete). */
export function heldNoticeSent(events: readonly EventEnvelope[]): MessageId | undefined {
  for (const e of events) {
    if (isEvent(e, 'message.sent') && e.data.kind === 'notice' && e.data.route === 'held') return e.data.messageId;
  }
  return undefined;
}

/** Article I Agent→Agent Question.messageId. */
export function questionSent(events: readonly EventEnvelope[]): MessageId | undefined {
  for (const e of events) {
    if (!isEvent(e, 'message.sent')) continue;
    if (e.data.kind !== 'question') continue;
    if (e.data.from.kind !== 'agent' || e.data.to.kind !== 'agent') continue;
    return e.data.messageId;
  }
  return undefined;
}

/** The supervisor asks the user, the question is still open (to wake the supervisor, to make him feel better, to make him feel better, to make sure he doesn't get hurt.next_call The members of the group ask questions into the next round.*/
export function leadUserQuestion(events: readonly EventEnvelope[]): MessageId | undefined {
  for (const e of events) {
    if (isEvent(e, 'agent.waiting_started') && e.data.on.kind === 'reply' && e.data.on.fromAgentId === 'user') {
      return e.data.on.messageId;
    }
  }
  return undefined;
}

export async function answerLeadPark(s: Scenario, questionId: MessageId): Promise<void> {
  const answerId = new SeededIds({ seed: s.script.ids.seed + 19, clock: s.clock }).next('msg');
  await s.orchestrator().answer({ messageId: answerId, inReplyTo: questionId, body: '不改，继续等' }, USER);
}

/** Add when supervisor is asked reply (in arguments)messageId Scripts are still not written.*/
export function appendLeadReply(s: Scenario, messageId: MessageId): void {
  const lead = s.script.models['lead'];
  if (lead === undefined) throw new Error('脚本缺 lead');
  if (lead.turns.some((one) => one.id === 'reply-member')) return;
  lead.turns.push({
    id: 'reply-member',
    when: { purpose: 'step' },
    expect: [{ toolsInclude: ['reply'] }],
    reply: {
      text: '答成员的布局问题。',
      toolCalls: [{
        name: 'reply',
        args: { messageId, summary: ASK_ANSWER_SUMMARY, answer: ASK_ANSWER_BODY },
      }],
      usage: { input: 420, output: 30 },
      stop: 'tool_calls',
    },
  });
}

/** adhoc The name of the member is the text of the model.send_message I can only use it.agentId (resolveAgent No reading modelText). */
export function agentIdByModelName(events: readonly EventEnvelope[], name: string): AgentId | undefined {
  for (const e of events) {
    if (!isEvent(e, 'agent.created')) continue;
    const n = e.data.name;
    if (typeof n === 'string' && n === name) return e.data.agentId;
    if (typeof n === 'object' && n !== null && 'modelText' in n && n.modelText === name) return e.data.agentId;
  }
  return undefined;
}

/** - Put it on.notice-b It's...to Switch to B.agentId. */
export function wireHeldRecipient(s: Scenario, agentId: AgentId): void {
  const worker = s.script.models['worker-a'];
  const turn = worker?.turns.find((one) => one.id === 'notice-b');
  const call = turn?.reply?.toolCalls?.[0];
  if (call === undefined || call.name !== 'send_message' || call.args === null || typeof call.args !== 'object' || Array.isArray(call.args)) {
    throw new Error('脚本缺 notice-b/send_message');
  }
  (call.args as { to: string }).to = agentId;
}

function leadAgentId(events: readonly EventEnvelope[]): AgentId | null {
  for (const e of events) {
    if (isEvent(e, 'agent.created') && e.data.origin === 'default') return e.data.agentId;
  }
  return null;
}

/** P2-06: Question answered in the record and extrapolated answered; held After the notification is finished undelivered. */
export function judgeAsk(events: readonly EventEnvelope[], rootTaskId: TaskId): { notes: string[]; problems: string[] } {
  const notes: string[] = [];
  const problems: string[] = [];
  const lead = leadAgentId(events);
  if (lead === null) problems.push('没有默认主管 Agent');

  const questions = events.filter((e): e is EventEnvelope<'message.sent'> => (
    isEvent(e, 'message.sent') && e.data.kind === 'question'
    && e.data.from.kind === 'agent' && e.data.to.kind === 'agent'
  ));
  const question = questions[0];
  if (question === undefined) problems.push('没有 Agent→Agent 的 question message.sent');
  else {
    if (question.data.deadline === undefined) problems.push('Agent 之间提问缺 deadline');
    else notes.push(`question ${question.data.messageId} 带 deadline`);
    if (question.data.route !== 'next_call' && question.data.route !== 'wake') {
      problems.push(`提问 route 应为 next_call/wake，实际 ${question.data.route}`);
    } else notes.push(`question route=${question.data.route}`);
    if (lead !== null && question.data.to.kind === 'agent' && question.data.to.agentId !== lead) {
      problems.push('提问收件人不是主管');
    }
  }

  const questionId = question?.data.messageId;
  const answers = events.filter((e): e is EventEnvelope<'message.sent'> => (
    isEvent(e, 'message.sent') && e.data.kind === 'answer' && e.data.inReplyTo === questionId
  ));
  if (questionId !== undefined && answers.length === 0) problems.push('没有对应的 answer message.sent');
  else if (answers.length > 0) notes.push(`answer inReplyTo=${questionId}`);

  const held = events.filter((e): e is EventEnvelope<'message.sent'> => (
    isEvent(e, 'message.sent') && e.data.kind === 'notice' && e.data.route === 'held'
  ));
  const firstHeld = held[0];
  if (firstHeld === undefined) problems.push('没有 route=held 的 notice');
  else notes.push(`held notice ${firstHeld.data.messageId}`);

  const projection = createWorldProjection({ checkBasis: true });
  const world = events.reduce((state, e) => projection.apply(state, e), projection.initial());
  if (questionId !== undefined) {
    const status = world.messages[questionId]?.status.value;
    if (status !== 'answered') problems.push(`提问推算状态是 ${status ?? '?'}，应为 answered`);
    else notes.push('推算提问 answered');
  }
  for (const notice of held) {
    const status = world.messages[notice.data.messageId]?.status.value;
    if (status !== 'undelivered') {
      problems.push(`held ${notice.data.messageId} 推算是 ${status ?? '?'}，应为 undelivered`);
    } else notes.push(`held 推算 undelivered`);
  }

  const rootEnded = events.some((e) => (
    (isEvent(e, 'task.stopped') || isEvent(e, 'task.completed') || isEvent(e, 'task.cancelled') || isEvent(e, 'task.failed'))
    && e.data.taskId === rootTaskId
  ));
  if (!rootEnded) problems.push('根任务没有结束事件');
  else notes.push('根任务已结束');

  return { notes, problems };
}
