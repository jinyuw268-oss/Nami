// World Snippet for Dialogue View Test: Handwritten state font (interface tests are not dependent on testkit The blogger says that the government is not responsible for the incident.CR-10) Fill out the pieces that you read in the dialogue view.
import type { AgentId, ApprovalRequest, AssignmentId, MessageId, TaskId, ToolCallId } from '@product/protocol';
import type { ApprovalState, AssignmentState, AssignmentStatus, InstructionState, MessageState, TaskState, ToolCallState, WorldState } from '@product/projection';
import { createWorldProjection } from '@product/projection';

const pad = (n: number): string => String(n).padStart(26, '0');
export const ids = {
  agent: `agt_${pad(1)}` as AgentId,
  root: `tsk_${pad(1)}` as TaskId,
  otherRoot: `tsk_${pad(2)}` as TaskId,
  child: `tsk_${pad(3)}` as TaskId,
  asg: (n: number): AssignmentId => `asg_${pad(n)}`,
  call: (n: number): ToolCallId => `tcl_${pad(n)}`,
  msg: (n: number): MessageId => `msg_${pad(n)}`,
  apr: (n: number): ApprovalRequest['approvalId'] => `apr_${pad(n)}`,
};

export const tracked = <T>(value: T, seq: number): { value: T; since: number; basis: number[] } => ({ value, since: seq * 1000, basis: [seq] });

export function task(taskId: TaskId, seq: number, extra: Partial<TaskState> = {}): TaskState {
  return {
    taskId, parentId: null, rootTaskId: taskId, title: '整理样例资料', seq, ts: seq * 1000,
    assigneeAgentId: tracked(null, seq), dependsOn: tracked([], seq), expectedOutputs: tracked([], seq),
    status: tracked('running', seq), openWork: tracked(null, seq), workCount: 0, returnCount: 0, artifacts: tracked([], seq), blockedBy: tracked([], seq),
    root: {
      request: '把样例资料整理成一页', workspace: 'out/tmp/sample/work', team: { source: 'adhoc' }, start: 'solo', leadAgentId: ids.agent,
      maxParallel: 1, paused: tracked(null, seq),
    },
    ...extra,
  };
}

export function assignment(n: number, seq: number, status: AssignmentStatus, rootTaskId: TaskId = ids.root): AssignmentState {
  return {
    assignmentId: ids.asg(n), taskId: rootTaskId, rootTaskId, assigneeAgentId: ids.agent, requester: { kind: 'user' }, purpose: 'work', attempt: 1,
    reason: 'initial', provider: 'builtin', seq, ts: seq * 1000, status: tracked(status, seq), paused: false, takenOver: false,
  };
}

export function toolCall(n: number, seq: number, status: ToolCallState['status']['value'], assignmentId: AssignmentId, approvalId?: ApprovalRequest['approvalId']): ToolCallState {
  return {
    toolCallId: ids.call(n), agentId: ids.agent, assignmentId, tool: 'sample.read', summary: `读取样例文件 ${n}`, seq, ts: seq * 1000, status: tracked(status, seq),
    ...(approvalId === undefined ? {} : { approvalId }),
  };
}

export function approval(n: number, seq: number, rootTaskId: TaskId = ids.root): ApprovalState {
  const request: ApprovalRequest = {
    approvalId: ids.apr(n), kind: 'action', subject: { kind: 'tool_call', stage: 'pre' }, agentId: ids.agent, rootTaskId,
    action: { summary: `读取样例目录 ${n}`, category: 'fs_outside', target: { kind: 'none' }, items: [], facts: [] },
    consequence: { text: '只读，不改任何东西', reversible: 'yes' }, rule: 'C-40.3',
    options: { answers: ['approve', 'deny'], scopes: ['once'], objects: [] }, route: 'user', group: `g${n}`,
  };
  return { approvalId: ids.apr(n), request, requestedSeq: seq, requestedAt: seq * 1000, status: { value: 'pending', since: seq, basis: [seq] } };
}

export function question(n: number, seq: number, status: MessageState['status']['value'], askedIn: AssignmentId): MessageState {
  return {
    messageId: ids.msg(n), from: { kind: 'agent', agentId: ids.agent }, to: { kind: 'user' }, kind: 'question', route: 'user',
    summary: `样例提问 ${n}`, body: `样例问题正文 ${n}：用哪个样例目录？`, seq, ts: seq * 1000, status: tracked(status, seq), askedIn,
  };
}

export function userMessage(n: number, seq: number, inReplyTo?: MessageId): MessageState {
  return {
    messageId: ids.msg(n), from: { kind: 'user' }, to: { kind: 'agent', agentId: ids.agent }, kind: inReplyTo === undefined ? 'chat' : 'answer', route: 'user',
    summary: `你的消息 ${n}`, body: `样例回话 ${n}`, seq, ts: seq * 1000, status: tracked('delivered', seq), ...(inReplyTo === undefined ? {} : { inReplyTo }),
  };
}

export function world(parts: Partial<Pick<WorldState, 'agents' | 'tasks' | 'assignments' | 'toolCalls' | 'messages' | 'approvals' | 'instructions'>>): WorldState {
  return { ...createWorldProjection().initial(), ...parts };
}

/** You give it to me.Agent Additional Directives 04b Section 15 InstructionState); includedIn Yes, I do.Agent I see it.*/
export function instruction(seq: number, text: string, extra: Partial<InstructionState> = {}): InstructionState {
  return { seq, ts: seq * 1000, kind: 'instruction', agentId: ids.agent, taskId: ids.root, rootTaskId: ids.root, text, urgent: false, ...extra };
}
