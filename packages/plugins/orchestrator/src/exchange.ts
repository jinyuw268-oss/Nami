// Questions, answers, messages, corrections.04b Section 7,10.1: Write message.sent, intervention.instruction_added Tell them to run or wait to do the loop.
// It's always the one who's always awakening.satisfied 04 Section 3.5: only responsible here notify Shouldn't he wake up without a sentence?
// Agent Only one task team can be sent between them.D-24♪ Ask busy people to come in ♪next_call/wake; those who ask questions ask questions about accreditation (consult); keep the notification for idle persons (held).
import type { AssignmentJob, CollabResult, RunInput } from '@product/contracts';
import type { AssignmentState, MessageState } from '@product/projection';
import type { ActorRef, AgentId, AssignmentId, EpochMs, MessageId, MessageSentData, ModelRef, Scope, Seq, TaskId, UserAttachmentInput } from '@product/protocol';
import { requireAttachments } from './attachments.js';
import { invalidState, running, type Ctx } from './core.js';
import { draft, reported, said, scopeOf, SYSTEM } from './drafts.js';
import { OrchestratorFailure } from './errors.js';
import type { Check, World } from './world.js';

const OPEN_QUESTION: ReadonlySet<string> = new Set(['pending', 'delivered']);
const LIVE: ReadonlySet<string> = new Set(['running', 'waiting']);
const UNENDED: ReadonlySet<string> = new Set(['queued', 'running', 'waiting', 'interrupted']);
const ENDED_TASK: ReadonlySet<string> = new Set(['completed', 'failed', 'stopped', 'cancelled']);
const ASK_DEADLINE_MS = 15 * 60 * 1000;
const NOT_IN_TEAM = '收件人不在本任务的团队里。';
const SELF = '不能发给自己。';
const NO_MODEL = '对方现在没有可用的模型，没法开答疑。';

const routeFor = (asg: AssignmentState | undefined): MessageSentData['route'] => (asg?.status.value === 'waiting' ? 'wake' : 'next_call');

/** Same team: the head, the sub-mandate holder, and the one who was appointed under this mandate.Agent (04b Section 7 Scope)*/
function inTeam(world: World, rootTaskId: TaskId, agentId: AgentId): boolean {
  if (world.tasks[rootTaskId]?.root?.leadAgentId === agentId) return true;
  for (const id of Object.keys(world.tasks)) {
    const task = world.tasks[id];
    if (task !== undefined && task.rootTaskId === rootTaskId && task.assigneeAgentId.value === agentId) return true;
  }
  for (const id of Object.keys(world.assignments)) {
    const asg = world.assignments[id];
    if (asg !== undefined && asg.rootTaskId === rootTaskId && asg.assigneeAgentId === agentId) return true;
  }
  return false;
}

/** Parsing by identification or by name (normal string); model text name not read (in the case of a group)CR-12). */
function resolveAgent(world: World, rootTaskId: TaskId, to: string): AgentId | { error: string } {
  if (world.agents[to as AgentId] !== undefined) {
    return inTeam(world, rootTaskId, to as AgentId) ? to as AgentId : { error: NOT_IN_TEAM };
  }
  const matches = Object.keys(world.agents).filter((id) => {
    const agent = world.agents[id];
    const name = agent?.spec.value.name;
    return agent !== undefined && !agent.archived && inTeam(world, rootTaskId, id as AgentId)
      && typeof name === 'string' && name === to;
  });
  if (matches.length === 1) {
    const id = matches[0];
    return id === undefined ? { error: NOT_IN_TEAM } : id as AgentId;
  }
  if (matches.length > 1) return { error: `团队里有多个叫「${to}」的 Agent，请用标识。` };
  return { error: NOT_IN_TEAM };
}

/** Incoming recipients are running or waiting assignments in this root: first seat, then the first one by serial number (A/AC.254/5/Add.1 and Corr.1).04b Section 7*/
function liveOf(world: World, rootTaskId: TaskId, agentId: AgentId): AssignmentState | undefined {
  const seat = world.agents[agentId]?.seat.value ?? undefined;
  if (seat !== undefined) {
    const asg = world.assignments[seat];
    if (asg !== undefined && asg.rootTaskId === rootTaskId && LIVE.has(asg.status.value)) return asg;
  }
  return Object.keys(world.assignments).sort().flatMap((id) => {
    const asg = world.assignments[id];
    return asg !== undefined && asg.rootTaskId === rootTaskId && asg.assigneeAgentId === agentId && LIVE.has(asg.status.value) ? [asg] : [];
  }).sort((a, b) => a.seq - b.seq)[0];
}

/** Incoming assignments (including queues) that are not completed in this root: if any, not idle (in the case of the United States of America)04b Section 7*/
function unendedOf(world: World, rootTaskId: TaskId, agentId: AgentId): AssignmentState | undefined {
  const live = liveOf(world, rootTaskId, agentId);
  if (live !== undefined) return live;
  return Object.keys(world.assignments).sort().flatMap((id) => {
    const asg = world.assignments[id];
    return asg !== undefined && asg.rootTaskId === rootTaskId && asg.assigneeAgentId === agentId && UNENDED.has(asg.status.value) ? [asg] : [];
  }).sort((a, b) => a.seq - b.seq)[0];
}

function modelRefOf(world: World, agentId: AgentId): ModelRef | undefined {
  const ref = world.agents[agentId]?.spec.value.modelRef;
  return ref === null || ref === undefined ? world.defaultModel.value ?? undefined : ref;
}

/** The recipient is running or waiting for the assignment loop to be told; lined up, no information (read the extrapolation when work starts).*/
function tell(ctx: Ctx, id: AssignmentId | undefined, input: RunInput): void {
  if (id === undefined || !LIVE.has(ctx.world().assignments[id]?.status.value ?? '')) return;
  ctx.runs.get(id)?.run.notify(input);
}

async function sent(ctx: Ctx, job: AssignmentJob, data: Omit<MessageSentData, 'messageId' | 'from'>, ok: string): Promise<{ result: CollabResult; messageId: MessageId }> {
  const asg = ctx.need(job.assignmentId);
  const messageId = ctx.deps.ids.next('msg');
  const from = { kind: 'agent' as const, agentId: job.agent.agentId };
  try {
    await ctx.write([draft('message.sent', { messageId, from, ...data }, from, scopeOf(asg))], running(job.assignmentId));
  } catch (error) {
    // Expected failure: assignment is terminated (stopped, delivered, failed) and the model is told in good faith.
    if (error instanceof OrchestratorFailure) return { result: { ok: false, text: error.message }, messageId };
    throw error;
  }
  return { result: { ok: true, text: ok }, messageId };
}

type DeliverTo =
  | { kind: 'user' }
  | { kind: 'busy'; agentId: AgentId; asg: AssignmentState; route: MessageSentData['route'] }
  | { kind: 'idle'; agentId: AgentId };

function deliverTo(ctx: Ctx, job: AssignmentJob, to: string): DeliverTo | { error: string } {
  if (to === 'user') return { kind: 'user' };
  const resolved = resolveAgent(ctx.world(), job.rootTaskId, to);
  if (typeof resolved !== 'string') return resolved;
  if (resolved === job.agent.agentId) return { error: SELF };
  const asg = unendedOf(ctx.world(), job.rootTaskId, resolved);
  if (asg === undefined) return { kind: 'idle', agentId: resolved };
  return { kind: 'busy', agentId: resolved, asg, route: routeFor(asg) };
}

export async function ask(ctx: Ctx, job: AssignmentJob, to: string, summary: string, question: string): Promise<CollabResult> {
  const dest = deliverTo(ctx, job, to);
  if ('error' in dest) return { ok: false, text: dest.error };
  if (dest.kind === 'user') {
    const { result, messageId } = await sent(ctx, job, {
      to: { kind: 'user' }, kind: 'question', summary: said(summary), body: said(question), route: 'user',
    }, '已问用户；这一批调用结束后停下来等，回答到了再继续。');
    return result.ok ? { ...result, yield: { on: { kind: 'reply', messageId, fromAgentId: 'user' } } } : result;
  }
  const deadline = (ctx.deps.clock.now() + ASK_DEADLINE_MS) as EpochMs;
  if (dest.kind === 'busy') {
    const { result, messageId } = await sent(ctx, job, {
      to: { kind: 'agent', agentId: dest.agentId }, kind: 'question', summary: said(summary), body: said(question),
      route: dest.route, deadline,
    }, '已问对方；这一批调用结束后停下来等，回答到了再继续。');
    if (!result.ok) return result;
    tell(ctx, dest.asg.assignmentId, { kind: 'message', messageId });
    return { ...result, yield: { on: { kind: 'reply', messageId, fromAgentId: dest.agentId }, deadline } };
  }
  const asg = ctx.need(job.assignmentId);
  const spec = ctx.world().agents[dest.agentId]?.spec.value;
  const modelRef = modelRefOf(ctx.world(), dest.agentId);
  if (spec === undefined || modelRef === undefined) return { ok: false, text: NO_MODEL };
  const messageId = ctx.deps.ids.next('msg');
  const assignmentId = ctx.deps.ids.next('asg');
  const from = { kind: 'agent' as const, agentId: job.agent.agentId };
  try {
    await ctx.write([
      draft('message.sent', {
        messageId, from, to: { kind: 'agent', agentId: dest.agentId }, kind: 'question',
        summary: said(summary), body: said(question), route: 'consult', deadline,
      }, from, scopeOf(asg)),
      draft('assignment.created', {
        assignmentId,
        taskId: job.taskId,
        assigneeAgentId: dest.agentId,
        requester: { kind: 'agent', agentId: job.agent.agentId },
        purpose: 'consult',
        attempt: 1,
        provider: spec.providerId,
        reason: 'consult',
        consultFor: messageId,
        modelRef,
        layers: spec.layers,
      }, SYSTEM, { rootTaskId: job.rootTaskId, taskId: job.taskId, agentId: dest.agentId, assignmentId }),
    ], running(job.assignmentId));
  } catch (error) {
    if (error instanceof OrchestratorFailure) return { ok: false, text: error.message };
    throw error;
  }
  return {
    ok: true,
    text: '已问对方；这一批调用结束后停下来等，回答到了再继续。',
    yield: { on: { kind: 'reply', messageId, fromAgentId: dest.agentId }, deadline },
  };
}

export async function sendMessage(ctx: Ctx, job: AssignmentJob, to: string, summary: string, body: string): Promise<CollabResult> {
  const dest = deliverTo(ctx, job, to);
  if ('error' in dest) return { ok: false, text: dest.error };
  if (dest.kind === 'user') {
    return (await sent(ctx, job, {
      to: { kind: 'user' }, kind: 'chat', summary: said(summary), body: said(body), route: 'user',
    }, '已发给用户。')).result;
  }
  // Free: write only held When the next time the other guy starts work in this place, runtime In.inbox (04b§ 7; root end still pending By extrapolation undelivered.
  if (dest.kind === 'idle') {
    return (await sent(ctx, job, {
      to: { kind: 'agent', agentId: dest.agentId }, kind: 'notice', summary: said(summary), body: said(body), route: 'held',
    }, '已留给对方；等它下次开工时送达。')).result;
  }
  const { result, messageId } = await sent(ctx, job, {
    to: { kind: 'agent', agentId: dest.agentId }, kind: 'notice', summary: said(summary), body: said(body), route: dest.route,
  }, '已发给对方。');
  if (result.ok) tell(ctx, dest.asg.assignmentId, { kind: 'message', messageId });
  return result;
}

export async function reply(ctx: Ctx, job: AssignmentJob, inReplyTo: MessageId, summary: string, answer: string): Promise<CollabResult> {
  const question = ctx.world().messages[inReplyTo];
  const mine = question?.kind === 'question' && question.to.kind === 'agent' && question.to.agentId === job.agent.agentId;
  if (question?.from.kind !== 'agent' || !mine) return { ok: false, text: `没有问你的提问 ${inReplyTo}` };
  if (!OPEN_QUESTION.has(question.status.value)) return { ok: false, text: `提问 ${inReplyTo} 已经结束了` };
  const asker = question.from.agentId;
  const seat = ctx.world().agents[asker]?.seat.value ?? undefined;
  const seatAsg = seat === undefined ? undefined : ctx.world().assignments[seat];
  const target = seatAsg !== undefined && seatAsg.rootTaskId === job.rootTaskId && LIVE.has(seatAsg.status.value)
    ? seatAsg
    : liveOf(ctx.world(), job.rootTaskId, asker);
  const to = { kind: 'agent' as const, agentId: asker };
  const route = routeFor(target);
  const asg = ctx.need(job.assignmentId);
  if (asg.purpose === 'consult') {
    const { evidence } = await ctx.evidenceOf(asg);
    const messageId = ctx.deps.ids.next('msg');
    const from = { kind: 'agent' as const, agentId: job.agent.agentId };
    const text = said(summary);
    try {
      await ctx.write([
        draft('message.sent', {
          messageId, from, to, kind: 'answer', summary: text, body: said(answer), inReplyTo, route,
        }, from, scopeOf(asg)),
        draft('assignment.completed', { assignmentId: asg.assignmentId, artifacts: [], via: 'reply' }, from, scopeOf(asg)),
        reported(asg, 'completed', evidence, from, { summary: text }),
      ], running(job.assignmentId));
    } catch (error) {
      if (error instanceof OrchestratorFailure) return { ok: false, text: error.message };
      throw error;
    }
    tell(ctx, target?.assignmentId, { kind: 'message', messageId });
    return { ok: true, text: '已回答。' };
  }
  const { result, messageId } = await sent(ctx, job, { to, kind: 'answer', summary: said(summary), body: said(answer), inReplyTo, route }, '已回答。');
  if (result.ok) tell(ctx, target?.assignmentId, { kind: 'message', messageId });
  return result;
}

/** User Answer Agent Asked 04b Section 7: Questions answered or are scrapped message.question_closed. */
function openQuestion(id: MessageId): (world: World) => OrchestratorFailure | MessageState & { from: { kind: 'agent'; agentId: AgentId } } {
  return (world) => {
    const q = world.messages[id];
    if (q === undefined) return new OrchestratorFailure('not_found', `没有提问 ${id}`);
    if (q.kind !== 'question' || q.to.kind !== 'user' || q.from.kind !== 'agent') return new OrchestratorFailure('invalid', `${id} 不是问你的提问`);
    if (!OPEN_QUESTION.has(q.status.value)) {
      return new OrchestratorFailure('precondition_failed', `提问 ${id} 已经${q.status.value === 'answered' ? '回答过' : '作废'}了`, { domain: 'message.question_closed', current: { status: q.status.value } });
    }
    return { ...q, from: q.from };
  };
}

export async function answer(ctx: Ctx, input: { messageId: MessageId; inReplyTo: MessageId; body: string; userAttachments?: UserAttachmentInput[] }, actor: ActorRef): Promise<MessageId> {
  const { messageId, inReplyTo, body } = input;
  const existing = ctx.world().messages[messageId];
  // Client re-transmits the same reply: already recorded, returned as it is.
  if (existing?.kind === 'answer' && existing.inReplyTo === inReplyTo && existing.from.kind === 'user') return messageId;
  if (existing !== undefined) throw new OrchestratorFailure('invalid', `消息 ${messageId} 已被别的消息用了`);
  const listed = input.userAttachments;
  if ((listed === undefined || listed.length === 0) && body.trim() === '') throw new OrchestratorFailure('invalid', '回答不能为空');
  const q = openQuestion(inReplyTo)(ctx.world());
  if (q instanceof OrchestratorFailure) throw q;
  const asg = q.askedIn === undefined ? undefined : ctx.world().assignments[q.askedIn];
  const scope: Scope = asg === undefined ? { agentId: q.from.agentId } : scopeOf(asg);
  const userAttachments = await requireAttachments(ctx, listed, scope.rootTaskId);
  const data: MessageSentData = {
    messageId, from: { kind: 'user' }, to: { kind: 'agent', agentId: q.from.agentId }, kind: 'answer', summary: body, body, inReplyTo, route: routeFor(asg),
    ...(userAttachments === undefined ? {} : { userAttachments }),
  };
  const check: Check = (world) => { const now = openQuestion(inReplyTo)(world); return now instanceof OrchestratorFailure ? now : undefined; };
  await ctx.write([draft('message.sent', data, actor, scope, userAttachments === undefined ? {} : { blobs: userAttachments.map((att) => att.blob) })], check);
  tell(ctx, q.askedIn, { kind: 'message', messageId });
  return messageId;
}

type InstructionTarget = { assignmentId: AssignmentId } | { taskId: TaskId };

/** 10.1 "Instruct whom": the assignment of the seat; the one that was not taken as waiting, interrupted or queued; the one that was designated is not over.*/
function targetOf(world: World, agentId: AgentId, target: InstructionTarget | undefined): { target: InstructionTarget; scope: Scope } | OrchestratorFailure {
  const agent = world.agents[agentId];
  if (agent === undefined || agent.archived) return new OrchestratorFailure('not_found', `没有 Agent ${agentId}`);
  if (target !== undefined && 'taskId' in target) {
    const task = world.tasks[target.taskId];
    if (task === undefined) return new OrchestratorFailure('not_found', `没有任务 ${target.taskId}`);
    if (ENDED_TASK.has(task.status.value)) return invalidState(`任务 ${target.taskId} 已经结束了`);
    return { target, scope: { rootTaskId: task.rootTaskId, taskId: target.taskId, agentId } };
  }
  const mine = Object.values(world.assignments)
    .filter((a): a is AssignmentState => a !== undefined && a.assigneeAgentId === agentId && UNENDED.has(a.status.value))
    .sort((a, b) => a.seq - b.seq);
  const picked = target === undefined
    ? mine.find((a) => a.assignmentId === agent.seat.value) ?? mine[0]
    : mine.find((a) => a.assignmentId === target.assignmentId);
  if (picked === undefined) return invalidState(target === undefined ? '它现在没有活，要交代新事请直接发起任务' : `委派 ${target.assignmentId} 不是它的或已经结束了`);
  return { target: { assignmentId: picked.assignmentId }, scope: scopeOf(picked) };
}

export async function addInstruction(
  ctx: Ctx, input: { agentId: AgentId; text: string; target?: InstructionTarget; urgent?: boolean; userAttachments?: UserAttachmentInput[] }, actor: ActorRef,
): Promise<Seq> {
  const listed = input.userAttachments;
  if ((listed === undefined || listed.length === 0) && input.text.trim() === '') throw new OrchestratorFailure('invalid', '指示不能为空');
  const picked = targetOf(ctx.world(), input.agentId, input.target);
  if (picked instanceof OrchestratorFailure) throw picked;
  const { target, scope } = picked;
  const userAttachments = await requireAttachments(ctx, listed, scope.rootTaskId);
  const check: Check = (world) => { const now = targetOf(world, input.agentId, target); return now instanceof OrchestratorFailure ? now : undefined; };
  const [written] = await ctx.write([draft('intervention.instruction_added', {
    agentId: input.agentId, text: input.text, target, urgent: input.urgent ?? false,
    ...(userAttachments === undefined ? {} : { userAttachments }),
  }, actor, scope, userAttachments === undefined ? {} : { blobs: userAttachments.map((att) => att.blob) })], check);
  if (written === undefined) throw new Error('执行记录没交回写下的纠偏');
  const live = 'assignmentId' in target ? target.assignmentId
    : [...ctx.runs.keys()].find((id) => ctx.world().assignments[id]?.taskId === target.taskId);
  tell(ctx, live, { kind: 'instruction', seq: written.seq });
  return written.seq;
}
