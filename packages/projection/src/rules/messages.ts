// The rules for calculating messages (in the future)04b Section 7; Section 15 MessageState: Stage 1 of the dialogue view.
// The question you asked ends when you answer or you're invalid.;Unwrite event:The Questioner's assignment is over.(Stop,Cancel,Failed,Reassignment,
// Restart Script assignment.interrupted), extrapolation voided Based on the termination of the assignment.
// You know which one of the agents is to be abolished, so write down.askedIn: ask you or your teammates to remember; the assignment of the incident is taken without the permission of the questioner (with the same tool called); messages@3).
// summary, body, seq, ts is the object of the dialogue view display and sorting (01 Section 4.2 1-1: sequentially aligned with serial numbers).
// held Note it.rootTaskId (takes)message.sent It's...scope;the mission is over and the mission is still in progress pending Timescale undelivered (P2-06).
import type { AssignmentId, EpochMs, EventEnvelope, MessageId, MessageSentData, ModelCallId, Party, Seq, TaskId, TextField, UserAttachment } from '@product/protocol';
import type { Projector } from '../projection.js';
import { track, type Tracked } from '../tracked.js';
import type { AgentState } from './agents.js';
import type { TaskState } from './tasks.js';
import { asCore, patch, sortedValues } from './core.js';

export type MessageStatus = 'pending' | 'delivered' | 'answered' | 'undelivered' | 'voided';

export interface MessageState {
  messageId: MessageId; from: Party; to: MessageSentData['to']; kind: MessageSentData['kind']; route: MessageSentData['route'];
  summary: TextField; body: TextField;
  inReplyTo?: MessageId; deadline?: EpochMs;
  seq: Seq; ts: EpochMs;
  status: Tracked<MessageStatus>; deliveredIn?: ModelCallId;
  askedIn?: AssignmentId;
  /** held The root of the notification: taken from message.sent It's...scope.rootTaskId root end mark undelivered Time.*/
  rootTaskId?: TaskId;
  /** The attachment to your message is missing.*/
  userAttachments?: UserAttachment[];
}

export type Messages = Record<string, MessageState>;
interface Before { agents: Record<string, AgentState>; tasks: Record<string, TaskState> }

const OPEN: ReadonlySet<MessageStatus> = new Set(['pending', 'delivered']);

function move(message: MessageState | undefined, to: MessageStatus, e: EventEnvelope): MessageState | undefined {
  if (message === undefined || !OPEN.has(message.status.value) || message.status.value === to) return undefined;
  return { ...message, status: track(to, e) };
}

/** I'll take your questions or ask your teammates.askedIn It's the only way to get the answer back.04b §7; messages@3). */
function askedIn(d: MessageSentData, e: EventEnvelope, before: Before): AssignmentId | undefined {
  if (d.kind !== 'question' || d.from.kind !== 'agent') return undefined;
  if (d.to.kind !== 'user' && d.to.kind !== 'agent') return undefined;
  return e.scope.assignmentId ?? before.agents[d.from.agentId]?.seat.value ?? undefined;
}

function sent(messages: Messages, d: MessageSentData, e: EventEnvelope, before: Before): Messages {
  const asker = askedIn(d, e, before);
  const rootTaskId = e.scope.rootTaskId;
  const added = patch(messages, d.messageId, {
    messageId: d.messageId, from: d.from, to: d.to, kind: d.kind, route: d.route, summary: d.summary, body: d.body,
    ...(d.inReplyTo === undefined ? {} : { inReplyTo: d.inReplyTo }),
    ...(d.deadline === undefined ? {} : { deadline: d.deadline }),
    seq: e.seq, ts: e.ts, status: track<MessageStatus>('pending', e),
    ...(asker === undefined ? {} : { askedIn: asker }),
    ...(rootTaskId === undefined ? {} : { rootTaskId }),
    ...(d.userAttachments === undefined ? {} : { userAttachments: d.userAttachments }),
  });
  if (d.kind !== 'answer' || d.inReplyTo === undefined) return added;
  const question = added[d.inReplyTo];
  return question?.kind === 'question' ? patch(added, d.inReplyTo, move(question, 'answered', e)) : added;
}

function voidQuestions(messages: Messages, assignmentId: AssignmentId, e: EventEnvelope): Messages {
  return sortedValues(messages)
    .filter((message) => message.askedIn === assignmentId)
    .reduce((next, message) => patch(next, message.messageId, move(message, 'voided', e)), messages);
}

function undeliverHeld(messages: Messages, rootTaskId: TaskId, e: EventEnvelope): Messages {
  return sortedValues(messages)
    .filter((message) => message.route === 'held' && message.rootTaskId === rootTaskId && message.status.value === 'pending')
    .reduce((next, message) => patch(next, message.messageId, move(message, 'undelivered', e)), messages);
}

function applyEvent(messages: Messages, event: EventEnvelope, before: Before): Messages {
  const e = asCore(event);
  switch (e.type) {
    case 'message.sent': return sent(messages, e.data, e, before);
    case 'message.delivered': {
      const moved = move(messages[e.data.messageId], 'delivered', e);
      return patch(messages, e.data.messageId, moved && { ...moved, deliveredIn: e.data.modelCallId });
    }
    case 'assignment.interrupted':
    case 'assignment.completed':
    case 'assignment.failed':
    case 'assignment.cancelled': return voidQuestions(messages, e.data.assignmentId, e);
    case 'task.completed':
    case 'task.failed':
    case 'task.cancelled':
    case 'task.stopped': {
      const task = before.tasks[e.data.taskId];
      return task?.root === undefined ? messages : undeliverHeld(messages, task.taskId, e);
    }
    default: return messages;
  }
}

export const messages: Projector<Messages, Before> = {
  name: 'messages', version: 3,
  initial: () => ({}),
  apply: applyEvent,
};
