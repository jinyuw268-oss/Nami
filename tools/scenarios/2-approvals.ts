// Scene 2-approvals (12 Section 5.5 2-8; 05 Section 8.2): two sub-paragraphs Agent It's a double-delay, one line, one line, one line; no answer is always waiting.
import type { AgentId, ApprovalId, EventEnvelope, PlanId, TaskId, ToolCallId } from '@product/protocol';
import { startAdhoc, stopRoot, waitProposed } from './2-plan.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const APPROVALS_SCRIPT = '2-approvals';
export const APPROVALS_REQUEST = '甲乙各自写工作文件夹外，验统一审批队列';

export { startAdhoc, stopRoot, waitProposed };

export async function confirmFirst(s: Scenario, planId: PlanId): Promise<void> {
  await s.orchestrator().confirmPlan(planId, 1, USER);
}

export function childTasks(events: readonly EventEnvelope[], rootTaskId: TaskId): Record<'a' | 'b', TaskId> {
  const found: Partial<Record<'a' | 'b', TaskId>> = {};
  for (const e of events) {
    if (!isEvent(e, 'task.created') || e.data.parentId !== rootTaskId) continue;
    const item = e.data.planItemId;
    if (item === 'a' || item === 'b') found[item] = e.data.taskId;
  }
  if (found.a === undefined || found.b === undefined) {
    throw new Error(`缺子任务：a=${found.a ?? '?'} b=${found.b ?? '?'}`);
  }
  return { a: found.a, b: found.b };
}

export function childAgentOf(events: readonly EventEnvelope[], taskId: TaskId): AgentId {
  for (const e of events) {
    if (isEvent(e, 'assignment.created') && e.data.purpose === 'work' && e.data.reason === 'initial' && e.data.taskId === taskId) {
      return e.data.assigneeAgentId;
    }
  }
  throw new Error(`缺任务 ${taskId} 的干活委派负责人`);
}

export interface PendingAsk {
  readonly approvalId: ApprovalId;
  readonly agentId: AgentId;
  readonly toolCallId: ToolCallId;
  readonly summary: string;
  readonly rule: string;
  readonly seq: number;
}

/** Two articles are pending approval (in accordance with Article 5 bis)seq). */
export function dualPendingAsks(
  events: readonly EventEnvelope[],
  agents: { readonly a: AgentId; readonly b: AgentId },
): { a: PendingAsk; b: PendingAsk } | undefined {
  const pending = new Map<AgentId, PendingAsk>();
  const resolved = new Set<ApprovalId>();
  for (const e of events) {
    if (isEvent(e, 'approval.resolved')) resolved.add(e.data.approvalId);
  }
  for (const e of events) {
    if (!isEvent(e, 'approval.requested')) continue;
    if (e.data.agentId === undefined || e.data.toolCallId === undefined) continue;
    if (resolved.has(e.data.approvalId)) continue;
    if (e.data.agentId !== agents.a && e.data.agentId !== agents.b) continue;
    pending.set(e.data.agentId, {
      approvalId: e.data.approvalId,
      agentId: e.data.agentId,
      toolCallId: e.data.toolCallId,
      summary: e.data.action.summary,
      rule: e.data.rule,
      seq: e.seq,
    });
  }
  const a = pending.get(agents.a);
  const b = pending.get(agents.b);
  if (a === undefined || b === undefined) return undefined;
  return { a, b };
}

export async function approveOnce(s: Scenario, approvalId: ApprovalId): Promise<void> {
  const policy = s.service.kernel.slot('policy');
  if (policy === undefined) throw new Error('policy 位置没有实现');
  await policy.queue.answer(approvalId, { kind: 'approve', scope: 'once' }, USER);
}

/**
 * 2-8 journal: 2 requests in line, each with a description Agent/(a) Operating/rules; the latter is still waiting;
 * The one that was approved can continue, the one that was not.tool.call_started.
 */
export function judgeApprovals(
  events: readonly EventEnvelope[],
  rootTaskId: TaskId,
  opts: {
    readonly dual: { readonly a: PendingAsk; readonly b: PendingAsk };
    readonly answered: 'a' | 'b';
    readonly afterAnswerSeq: number;
  },
): { notes: string[]; problems: string[] } {
  const notes: string[] = [];
  const problems: string[] = [];
  const tasks = childTasks(events, rootTaskId);
  const agents = { a: childAgentOf(events, tasks.a), b: childAgentOf(events, tasks.b) };
  if (agents.a === agents.b) problems.push('甲乙不是两个 Agent');
  else notes.push('甲乙是两个不同 Agent');

  const { dual, answered, afterAnswerSeq } = opts;
  if (dual.a.agentId !== agents.a || dual.b.agentId !== agents.b) {
    problems.push('双请求的 Agent 与子任务负责人对不上');
  }
  for (const [label, ask] of [['甲', dual.a], ['乙', dual.b]] as const) {
    if (ask.summary.trim().length === 0) problems.push(`${label} 的审批没有操作摘要`);
    else notes.push(`${label} 请求：Agent=${ask.agentId} 操作=${ask.summary} 规则=${ask.rule}`);
  }
  if (dual.a.approvalId === dual.b.approvalId) problems.push('两条请求共用同一个 approvalId');
  else notes.push('两条请求各有 approvalId，进同一队列');

  const answeredAsk = answered === 'a' ? dual.a : dual.b;
  const waitingAsk = answered === 'a' ? dual.b : dual.a;
  const resolved = events.find((e) => isEvent(e, 'approval.resolved')
    && e.data.approvalId === answeredAsk.approvalId && e.seq >= afterAnswerSeq);
  if (resolved === undefined || !isEvent(resolved, 'approval.resolved') || resolved.data.decision !== 'approved') {
    problems.push('被批的那条没有 approval.resolved approved');
  } else notes.push(`已批 ${answered} → approved`);

  const stillAsked = events.some((e) => isEvent(e, 'approval.requested') && e.data.approvalId === waitingAsk.approvalId);
  const waitingResolved = events.some((e) => isEvent(e, 'approval.resolved') && e.data.approvalId === waitingAsk.approvalId);
  if (!stillAsked) problems.push('未批的那条没有 approval.requested');
  else if (waitingResolved) problems.push('未批的那条被提前 resolved（应一直等）');
  else notes.push('未批的那条仍在等（C-97）');

  const answeredStarted = events.some((e) => isEvent(e, 'tool.call_started')
    && e.data.toolCallId === answeredAsk.toolCallId && e.seq >= afterAnswerSeq);
  const waitingStarted = events.some((e) => isEvent(e, 'tool.call_started')
    && e.data.toolCallId === waitingAsk.toolCallId);
  if (!answeredStarted) problems.push('被批的那条没有 tool.call_started');
  else notes.push('被批的那条已开工');
  if (waitingStarted) problems.push('未批的那条出现了 tool.call_started（应互不影响、一直等）');
  else notes.push('未批的那条没有开工');

  return { notes, problems };
}
