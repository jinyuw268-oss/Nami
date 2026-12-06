// Scene 2-handoff (12 Section 5.5 2-4; 04b Section 6.7; 01 Section 4.2: AAcec, B/C/L handoff.delivered and outputs. 5
import type { AgentId, EventEnvelope, PlanId, TaskId } from '@product/protocol';
import { startAdhoc, stopRoot, waitProposed } from './2-plan.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const HANDOFF_SCRIPT = '2-handoff';
export const HANDOFF_REQUEST = '写甲乙丙并交接，验谁交给谁与产出';

export { startAdhoc, stopRoot, waitProposed };

export async function confirmFirst(s: Scenario, planId: PlanId): Promise<void> {
  await s.orchestrator().confirmPlan(planId, 1, USER);
}

/** Submission itemId → taskId (First take)task.created). */
export function childTasks(events: readonly EventEnvelope[], rootTaskId: TaskId): Record<'a' | 'b' | 'c', TaskId> {
  const found: Partial<Record<'a' | 'b' | 'c', TaskId>> = {};
  for (const e of events) {
    if (!isEvent(e, 'task.created') || e.data.parentId !== rootTaskId) continue;
    const item = 'planItemId' in e.data ? e.data.planItemId : undefined;
    if (item === 'a' || item === 'b' || item === 'c') found[item] = e.data.taskId;
  }
  if (found.a === undefined || found.b === undefined || found.c === undefined) {
    throw new Error(`缺子任务：a=${found.a ?? '?'} b=${found.b ?? '?'} c=${found.c ?? '?'}`);
  }
  return { a: found.a, b: found.b, c: found.c };
}

export function childrenCompleted(events: readonly EventEnvelope[], tasks: Record<'a' | 'b' | 'c', TaskId>): boolean {
  const done = new Set(
    events.filter((e) => isEvent(e, 'task.completed')).map((e) => (isEvent(e, 'task.completed') ? e.data.taskId : '')),
  );
  return done.has(tasks.a) && done.has(tasks.b) && done.has(tasks.c);
}

function leadAgentId(events: readonly EventEnvelope[]): AgentId | null {
  for (const e of events) {
    if (isEvent(e, 'agent.created') && e.data.origin === 'default') return e.data.agentId;
  }
  return null;
}

function agentOfTask(events: readonly EventEnvelope[], taskId: TaskId): AgentId | null {
  for (const e of events) {
    if (isEvent(e, 'assignment.created') && e.data.purpose === 'work' && e.data.reason === 'initial' && e.data.taskId === taskId) {
      return e.data.assigneeAgentId;
    }
  }
  return null;
}

function artifactsById(events: readonly EventEnvelope[]): Map<string, EventEnvelope<'artifact.recorded'>> {
  const map = new Map<string, EventEnvelope<'artifact.recorded'>>();
  for (const e of events) {
    if (isEvent(e, 'artifact.recorded')) map.set(e.data.artifactId, e);
  }
  return map;
}

/** 2-4 journal: who to whom to hand over, output to match artifact.recorded;fields fromStillBusy/sameAgent Qui.*/
export function judgeHandoff(events: readonly EventEnvelope[], rootTaskId: TaskId): { notes: string[]; problems: string[] } {
  const notes: string[] = [];
  const problems: string[] = [];
  const tasks = childTasks(events, rootTaskId);
  const lead = leadAgentId(events);
  if (lead === null) problems.push('没有默认主管 Agent');
  const agentA = agentOfTask(events, tasks.a);
  const agentB = agentOfTask(events, tasks.b);
  const agentC = agentOfTask(events, tasks.c);
  if (agentA === null || agentB === null || agentC === null) problems.push('缺甲/乙/丙的 initial 干活委派');

  const handoffs = events.filter((e): e is EventEnvelope<'handoff.delivered'> => isEvent(e, 'handoff.delivered'));
  if (handoffs.length < 3) problems.push(`handoff.delivered 应至少 3 条，实际 ${handoffs.length}`);
  else notes.push(`handoff.delivered ${handoffs.length} 条`);

  const recorded = artifactsById(events);
  for (const h of handoffs) {
    if (typeof h.data.fromStillBusy !== 'boolean' || typeof h.data.sameAgent !== 'boolean') {
      problems.push(`交接 ${h.data.handoffId} 缺 fromStillBusy/sameAgent`);
    }
    if (h.data.artifacts.length === 0) problems.push(`交接 ${h.data.handoffId} 没有产出`);
    for (const artId of h.data.artifacts) {
      if (!recorded.has(artId)) problems.push(`交接 ${h.data.handoffId} 的产出 ${artId} 没有 artifact.recorded`);
    }
  }

  const aToC = handoffs.find((h) => h.data.fromTaskId === tasks.a && h.data.forTaskId === tasks.c);
  if (aToC === undefined) problems.push('缺甲→丙的交接（forTaskId=丙）');
  else {
    if (agentA !== null && aToC.data.fromAgentId !== agentA) problems.push('甲→丙交接的交出者不是甲');
    if (agentC !== null && aToC.data.toAgentId !== agentC) problems.push('甲→丙交接的接收者不是丙');
    if (aToC.data.sameAgent !== false) problems.push('甲→丙交接 sameAgent 应为 false');
    notes.push('甲→丙交接带产出');
  }

  const bToLead = handoffs.find((h) => h.data.fromTaskId === tasks.b && h.data.forTaskId === null);
  if (bToLead === undefined) problems.push('缺乙交回主管的交接（forTaskId=null）');
  else {
    if (lead !== null && bToLead.data.toAgentId !== lead) problems.push('乙交回的接收者不是主管');
    if (bToLead.data.sameAgent !== false) problems.push('乙交回 sameAgent 应为 false');
    notes.push('乙→主管交接带产出');
  }

  const cToLead = handoffs.find((h) => h.data.fromTaskId === tasks.c && h.data.forTaskId === null);
  if (cToLead === undefined) problems.push('缺丙交回主管的交接（forTaskId=null）');
  else {
    if (lead !== null && cToLead.data.toAgentId !== lead) problems.push('丙交回的接收者不是主管');
    notes.push('丙→主管交接带产出');
  }

  if (problems.length === 0 && recorded.size >= 3) notes.push('每条交接的产出都能对上 artifact.recorded');
  return { notes, problems };
}
