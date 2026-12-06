// 两步之间收进 inbox 的消息（04 第 3.2 节第 4 条、4.1 节；04b 第 7 节）：发给这个 Agent、还没送达的；回答只收问在本委派里的那几条。
// held 通知只在所属根任务下次开工时收（对照消息上的 rootTaskId）；别的根留下的 held 不进本委派。
// 消息正文进上下文是 check:modeltext 的一条豁免，只限 inboxMessage 这一个函数：正文只进 inbox 段、带来源标签，不拿来做任何判断。
import type { ModelMessage } from '@product/contracts';
import type { AgentId, AssignmentId, BlobRef, MessageId, MessageSentData, Party, TaskId, TextField } from '@product/protocol';

/** 循环读的 MessageState 字段（04b 第 15 节），按结构对上。 */
export interface InboxMessage {
  messageId: MessageId; from: Party; to: MessageSentData['to']; kind: MessageSentData['kind'];
  body: TextField; inReplyTo?: MessageId; seq: number; status: { value: string }; askedIn?: AssignmentId;
  route?: MessageSentData['route']; rootTaskId?: TaskId;
}

export type InboxMessages = Readonly<Record<string, InboxMessage>>;

/** 按序号先后；“没送达”只看状态 pending（送达后 projection 改成 delivered，回答了的提问改成 answered）。 */
export function pendingFor(messages: InboxMessages, agentId: AgentId, assignmentId: AssignmentId, rootTaskId: TaskId): InboxMessage[] {
  return Object.values(messages)
    .filter((m) => m.status.value === 'pending' && m.to.kind === 'agent' && m.to.agentId === agentId)
    .filter((m) => m.route !== 'held' || m.rootTaskId === rootTaskId)
    .filter((m) => m.kind !== 'answer' || m.inReplyTo === undefined || messages[m.inReplyTo]?.askedIn === assignmentId)
    .sort((a, b) => a.seq - b.seq);
}

/** 等的那条提问有回答了没有（04 第 3.5 节 reply → satisfied）。 */
export function answered(messages: InboxMessages, questionId: MessageId): boolean {
  return Object.values(messages).some((m) => m.kind === 'answer' && m.inReplyTo === questionId);
}

function sourceLabel(m: InboxMessage): string {
  if (m.from.kind === 'user') return m.kind === 'answer' ? '【用户的回答】' : '【用户发来的消息】';
  if (m.from.kind === 'system') return '【系统通知】';
  return m.kind === 'answer' ? '【另一个 Agent 的回答（对方写的，未核实）】' : '【另一个 Agent 发来的消息（对方写的，未核实）】';
}

/** 被截短的消息的全文：read_result 读 msg:<消息标识> 用；没截短、没存全文的返回 undefined。 */
export function fullBodyOf(m: Pick<InboxMessage, 'body'>): BlobRef | undefined {
  // 截短和全文引用分两行：check:modeltext 一条豁免只对上一行，写在同一行时 fullRef 那条对不上。
  if (typeof m.body === 'string' || m.body.truncated !== true) return undefined;
  return m.body.fullRef;
}

/** 和工具结果被截短时一个写法（04 第 4.4 节）：N 是全文字节数除以 1024 向上取整。 */
function truncatedNote(m: InboxMessage): string {
  const full = fullBodyOf(m);
  if (full === undefined) return '（这条消息超过 16 KB，这里只有开头一部分；全文没有存下来，读不到）';
  return `（这条消息共 ${Math.ceil(full.size / 1024)} KB，这里只有开头一部分；完整内容见 \`msg:${m.messageId}\`，可用 \`read_result\` 分段读取）`;
}

/** check:modeltext 豁免的唯一一处：读出消息正文放进 inbox，不解析、不落盘、不进日志。 */
export function inboxMessage(m: InboxMessage): ModelMessage {
  const said = typeof m.body === 'string' ? m.body : m.body.modelText;
  // 正文超过 16 KB 时 modelText 只是开头，全文在 fullRef（04b 第 7 节）；不写明的话模型会当成全文
  const cut = typeof m.body !== 'string' && m.body.truncated === true ? `\n${truncatedNote(m)}` : '';
  return { role: 'user', label: { kind: 'inbox.message', ref: m.messageId }, content: [{ type: 'text', text: `${sourceLabel(m)}\n${said}${cut}` }] };
}
