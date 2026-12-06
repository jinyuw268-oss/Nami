// In between two steps.inbox (04 § 3.2 § 4, 4.1 §; 04b Section 7: sent to this Agent, not yet delivered; the answer is only those in this assignment.
// held Only for the next start of the mission.rootTaskId♪ The other roots left behind ♪held Not on this assignment.
// Message text in context check:modeltext I'm not going to be able to do anything.inboxMessage This function: text only inbox The section, with the source label, without any judgment.
import type { ModelMessage } from '@product/contracts';
import type { AgentId, AssignmentId, BlobRef, MessageId, MessageSentData, Party, TaskId, TextField } from '@product/protocol';

/** Cycle reading.MessageState Fields (%1)04b Section 15, Align top by structure*/
export interface InboxMessage {
  messageId: MessageId; from: Party; to: MessageSentData['to']; kind: MessageSentData['kind'];
  body: TextField; inReplyTo?: MessageId; seq: number; status: { value: string }; askedIn?: AssignmentId;
  route?: MessageSentData['route']; rootTaskId?: TaskId;
}

export type InboxMessages = Readonly<Record<string, InboxMessage>>;

/** Ordered; "not delivered" only for status pending (After service)projection Replace with delivered The answer to the question should read answered). */
export function pendingFor(messages: InboxMessages, agentId: AgentId, assignmentId: AssignmentId, rootTaskId: TaskId): InboxMessage[] {
  return Object.values(messages)
    .filter((m) => m.status.value === 'pending' && m.to.kind === 'agent' && m.to.agentId === agentId)
    .filter((m) => m.route !== 'held' || m.rootTaskId === rootTaskId)
    .filter((m) => m.kind !== 'answer' || m.inReplyTo === undefined || messages[m.inReplyTo]?.askedIn === assignmentId)
    .sort((a, b) => a.seq - b.seq);
}

/** 04 Section 3.5 reply → satisfied). */
export function answered(messages: InboxMessages, questionId: MessageId): boolean {
  return Object.values(messages).some((m) => m.kind === 'answer' && m.inReplyTo === questionId);
}

function sourceLabel(m: InboxMessage): string {
  if (m.from.kind === 'user') return m.kind === 'answer' ? '【用户的回答】' : '【用户发来的消息】';
  if (m.from.kind === 'system') return '【系统通知】';
  return m.kind === 'answer' ? '【另一个 Agent 的回答（对方写的，未核实）】' : '【另一个 Agent 发来的消息（对方写的，未核实）】';
}

/** The text of the message that was intercepted: read_result Read it.msg:< Message ID> for; not short, not full text returned undefined. */
export function fullBodyOf(m: Pick<InboxMessage, 'body'>): BlobRef | undefined {
  // The short and full quote is divided into two lines: check:modeltext An exemption is only in the previous line, and it is written in the same line.fullRef That one's not right.
  if (typeof m.body === 'string' || m.body.truncated !== true) return undefined;
  return m.body.fullRef;
}

/** and the result of the tool is short in one way (04 Section 4.4): N is the full text section divided by 1024 to pick up the whole.*/
function truncatedNote(m: InboxMessage): string {
  const full = fullBodyOf(m);
  if (full === undefined) return '（这条消息超过 16 KB，这里只有开头一部分；全文没有存下来，读不到）';
  return `（这条消息共 ${Math.ceil(full.size / 1024)} KB，这里只有开头一部分；完整内容见 \`msg:${m.messageId}\`，可用 \`read_result\` 分段读取）`;
}

/** check:modeltext The only thing that's exempt: read the text and put it in.inbox No dissecting, no dropping, no loging.*/
export function inboxMessage(m: InboxMessage): ModelMessage {
  const said = typeof m.body === 'string' ? m.body : m.body.modelText;
  // Texts above 16 KB Time modelText It's just the beginning. The whole text is...fullRef (04b Section 7: the model will be used as full text if not specified
  const cut = typeof m.body !== 'string' && m.body.truncated === true ? `\n${truncatedNote(m)}` : '';
  return { role: 'user', label: { kind: 'inbox.message', ref: m.messageId }, content: [{ type: 'text', text: `${sourceLabel(m)}\n${said}${cut}` }] };
}
