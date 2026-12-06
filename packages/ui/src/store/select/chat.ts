// 对话视图的条目（07 第 5.2 节）：从世界状态推出一个根任务的工作日志，按创建时的序号排（任务、委派、工具调用都带创建序号和时间，状态后来变了行也不跳）。纯函数，不读时钟。
// 阶段 1 的子集：你说的话（根任务原话、你发的消息、你的补充指示和它被 Agent 看到了没有）、分派、工具调用（带它的审批卡片）、Agent 问你的提问、没挂在工具调用上的审批。
// 方案卡片、模型调用、交接、自述、压缩等条目要等对应的推算字段（WorldState 里还没有），这里不造。
import type { AssignmentId, Seq, TaskId } from '@product/protocol';
import { instructionsForRoot, type ApprovalState, type AssignmentState, type InstructionState, type MessageState, type TaskState, type ToolCallState, type WorldState } from '@product/projection';

export type ChatEntry =
  | { readonly kind: 'user_request'; readonly key: string; readonly seq: Seq; readonly ts: number; readonly task: TaskState }
  | { readonly kind: 'user_message'; readonly key: string; readonly seq: Seq; readonly ts: number; readonly message: MessageState }
  | { readonly kind: 'instruction'; readonly key: string; readonly seq: Seq; readonly ts: number; readonly instruction: InstructionState; readonly seen: boolean }
  | { readonly kind: 'assignment'; readonly key: string; readonly seq: Seq; readonly ts: number; readonly assignment: AssignmentState }
  | { readonly kind: 'tool_call'; readonly key: string; readonly seq: Seq; readonly ts: number; readonly call: ToolCallState; readonly approval?: ApprovalState }
  | { readonly kind: 'question'; readonly key: string; readonly seq: Seq; readonly ts: number; readonly message: MessageState; readonly assignment?: AssignmentState }
  | { readonly kind: 'approval'; readonly key: string; readonly seq: Seq; readonly ts: number; readonly approval: ApprovalState };

const ROOT_DONE: ReadonlySet<string> = new Set(['completed', 'failed', 'stopped', 'cancelled']);

export function rootTasks(world: WorldState): TaskState[] {
  return Object.values(world.tasks).filter((task) => task.parentId === null).sort((a, b) => a.seq - b.seq);
}

/** 没有指定就取最近一个没结束的根任务，没有就取最近一个（07 第 4 节）。 */
export function defaultRoot(world: WorldState): TaskId | undefined {
  const roots = rootTasks(world);
  const open = roots.filter((task) => !ROOT_DONE.has(task.status.value));
  return (open.at(-1) ?? roots.at(-1))?.taskId;
}

export function effectiveRoot(world: WorldState, chosen: TaskId | null): TaskId | undefined {
  return chosen !== null && world.tasks[chosen] !== undefined ? chosen : defaultRoot(world);
}

/** 你发的消息属于哪个根任务：回答跟着它回答的那条提问；别的（补充指示）跟着收件 Agent 在发送时最近接的那个委派。 */
function userMessageRoot(world: WorldState, message: MessageState): TaskId | undefined {
  if (message.inReplyTo !== undefined) {
    const asked = world.messages[message.inReplyTo]?.askedIn;
    return asked === undefined ? undefined : world.assignments[asked]?.rootTaskId;
  }
  if (message.to.kind !== 'agent') return undefined;
  const agentId = message.to.agentId;
  // 委派标识按创建先后排（和事件标识同一种编码），取最近的一个。
  let best: AssignmentState | undefined;
  for (const assignment of Object.values(world.assignments)) {
    if (assignment.assigneeAgentId === agentId && (best === undefined || assignment.assignmentId > best.assignmentId)) best = assignment;
  }
  return best?.rootTaskId;
}

export function selectChat(world: WorldState, rootTaskId: TaskId): ChatEntry[] {
  const root = world.tasks[rootTaskId];
  if (root === undefined) return [];
  const assignmentRoot = (id: AssignmentId | undefined): TaskId | undefined => (id === undefined ? undefined : world.assignments[id]?.rootTaskId);
  const entries: ChatEntry[] = [];
  // 你的原话用根任务创建时的序号和时间（B4：TaskState 带 seq、ts），排在它之后创建的东西前面。
  if (root.root !== undefined) entries.push({ kind: 'user_request', key: `req:${root.taskId}`, seq: root.seq, ts: root.ts, task: root });

  for (const assignment of Object.values(world.assignments)) {
    if (assignment.rootTaskId !== rootTaskId) continue;
    entries.push({ kind: 'assignment', key: `asg:${assignment.assignmentId}`, seq: assignment.seq, ts: assignment.ts, assignment });
  }

  const embedded = new Set<string>();
  for (const call of Object.values(world.toolCalls)) {
    if (assignmentRoot(call.assignmentId) !== rootTaskId) continue;
    const approval = call.approvalId === undefined ? undefined : world.approvals[call.approvalId];
    if (approval !== undefined) embedded.add(approval.approvalId);
    entries.push({
      kind: 'tool_call', key: `tcl:${call.toolCallId}`, seq: call.seq, ts: call.ts, call, ...(approval === undefined ? {} : { approval }),
    });
  }
  // 审批挂在所属工具调用下面；没有工具调用的（如预算请求）单独一条。
  for (const approval of Object.values(world.approvals)) {
    if (embedded.has(approval.approvalId) || approval.request.rootTaskId !== rootTaskId) continue;
    entries.push({ kind: 'approval', key: `apr:${approval.approvalId}`, seq: approval.requestedSeq, ts: approval.requestedAt, approval });
  }

  for (const message of Object.values(world.messages)) {
    if (message.kind === 'question' && message.to.kind === 'user') {
      if (assignmentRoot(message.askedIn) !== rootTaskId) continue;
      const assignment = message.askedIn === undefined ? undefined : world.assignments[message.askedIn];
      entries.push({ kind: 'question', key: `msg:${message.messageId}`, seq: message.seq, ts: message.ts, message, ...(assignment === undefined ? {} : { assignment }) });
    } else if (message.from.kind === 'user' && userMessageRoot(world, message) === rootTaskId) {
      entries.push({ kind: 'user_message', key: `msg:${message.messageId}`, seq: message.seq, ts: message.ts, message });
    }
  }
  // 你的补充指示（和带附言的审批答复）：includedIn 有就是 Agent 看到了（它第一次被列进模型调用的输入）。
  for (const item of instructionsForRoot(world, rootTaskId)) {
    entries.push({ kind: 'instruction', key: `ins:${item.seq}`, seq: item.seq, ts: item.ts, instruction: item, seen: item.includedIn !== undefined });
  }
  return entries.sort((a, b) => a.seq - b.seq || a.key.localeCompare(b.key));
}

/** “等你处理”里的提问：还没回答、也没被作废的。 */
export function pendingQuestions(world: WorldState): MessageState[] {
  return Object.values(world.messages)
    .filter((message) => message.kind === 'question' && message.to.kind === 'user' && message.status.value === 'pending')
    .sort((a, b) => a.seq - b.seq);
}
