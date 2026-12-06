// 消息的推算规则（04b 第 7 节；第 15 节 MessageState）：阶段 1 对话视图用到的部分。
// 问你的提问只在你回答或作废时结束；作废不另写事件：提问方的委派先结束了（停止、取消、失败、改派、
// 重启补写的 assignment.interrupted），推算标 voided，依据是那条委派结束事件。
// 作废要知道是哪个委派问的，所以记下 askedIn：问你或问队友都记；事件带的委派，没带就取提问方当时占着的席位（同工具调用；messages@3）。
// summary、body、seq、ts 是对话视图显示和排序要的（01 第 4.2 节 1-1：先后与序号一致）。
// held 的通知记下 rootTaskId（取 message.sent 的 scope）；该根任务结束仍 pending 时标 undelivered（P2-06）。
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
  /** held 通知所属根任务：取自 message.sent 的 scope.rootTaskId，根结束标 undelivered 时用。 */
  rootTaskId?: TaskId;
  /** 你这条消息带的附件（07 第 5.6 节）。没有就省略。 */
  userAttachments?: UserAttachment[];
}

export type Messages = Record<string, MessageState>;
interface Before { agents: Record<string, AgentState>; tasks: Record<string, TaskState> }

const OPEN: ReadonlySet<MessageStatus> = new Set(['pending', 'delivered']);

function move(message: MessageState | undefined, to: MessageStatus, e: EventEnvelope): MessageState | undefined {
  if (message === undefined || !OPEN.has(message.status.value) || message.status.value === to) return undefined;
  return { ...message, status: track(to, e) };
}

/** 问你或问队友的提问都记 askedIn，作废与把回答送回提问委派都靠它（04b §7；messages@3）。 */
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
