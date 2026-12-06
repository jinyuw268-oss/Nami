// The entry for the dialogue view (07 Section 5.2): a working log with the root task from the state of the world, numbered by the creation (task, assignment, tool call with serial number and time, later changed status and did not jump). Pure function, not reading clock.
// Phase 1: Your words, your messages, your additional instructions and it was given to the people who were working for you.Agent Seen no, assigned, tools called (with its approved card), Agent Ask your questions, no approvals on the tool call.
// Program cards, model calls, interlocking, self-presentation, compression, etc., must wait for corresponding extrapolation fields ()WorldState It's not here yet.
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

/** Take the last uncompleted root without specifying, take the last (Section 4).*/
export function defaultRoot(world: WorldState): TaskId | undefined {
  const roots = rootTasks(world);
  const open = roots.filter((task) => !ROOT_DONE.has(task.status.value));
  return (open.at(-1) ?? roots.at(-1))?.taskId;
}

export function effectiveRoot(world: WorldState, chosen: TaskId | null): TaskId | undefined {
  return chosen !== null && world.tasks[chosen] !== undefined ? chosen : defaultRoot(world);
}

/** Which one of your messages is on the list: answer the question you followed; and follow the other (additional instructions) with the incoming message?Agent The recent assignment at the time of the dispatch.*/
function userMessageRoot(world: WorldState, message: MessageState): TaskId | undefined {
  if (message.inReplyTo !== undefined) {
    const asked = world.messages[message.inReplyTo]?.askedIn;
    return asked === undefined ? undefined : world.assignments[asked]?.rootTaskId;
  }
  if (message.to.kind !== 'agent') return undefined;
  const agentId = message.to.agentId;
  // The assignment mark is the most recent one, according to the creation order (the same code as the event identifier).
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
  // The number and time you created the original words in the root job (in the original words).B4: TaskState- Yeah.seq, ts And in front of what it creates.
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
  // Approvals are attached to the instrument(s) to which they belong; no tools (e.g., budget request) are available in a separate article.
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
  // Your additional instructions (and accompanying approval responses): includedIn Yes, I do.Agent I see it.
  for (const item of instructionsForRoot(world, rootTaskId)) {
    entries.push({ kind: 'instruction', key: `ins:${item.seq}`, seq: item.seq, ts: item.ts, instruction: item, seen: item.includedIn !== undefined });
  }
  return entries.sort((a, b) => a.seq - b.seq || a.key.localeCompare(b.key));
}

/** "Wait till you take care of the question: Unresponded, undefended."*/
export function pendingQuestions(world: WorldState): MessageState[] {
  return Object.values(world.messages)
    .filter((message) => message.kind === 'question' && message.to.kind === 'user' && message.status.value === 'pending')
    .sort((a, b) => a.seq - b.seq);
}
