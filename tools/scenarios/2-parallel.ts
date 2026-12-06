// Scene 2-parallel (12 Section 5.5 2-3, 2-7; 04b Section 5.1-5.3: No overlap of reliance and priority of reliance; I-07 One for each mission initial.
import type { EventEnvelope, PlanId, TaskId } from '@product/protocol';
import { startAdhoc, stopRoot, waitProposed } from './2-plan.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const PARALLEL_SCRIPT = '2-parallel';
export const PARALLEL_REQUEST = '并行写甲乙，再写依赖甲的丙';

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

function workInterval(
  events: readonly EventEnvelope[],
  taskId: TaskId,
): { assignmentId: string; start: number; end: number } | undefined {
  let assignmentId: string | undefined;
  let start: number | undefined;
  let end: number | undefined;
  for (const e of events) {
    if (isEvent(e, 'assignment.created') && e.data.purpose === 'work' && e.data.taskId === taskId && e.data.reason === 'initial') {
      assignmentId = e.data.assignmentId;
    }
  }
  if (assignmentId === undefined) return undefined;
  for (const e of events) {
    if (isEvent(e, 'assignment.started') && e.data.assignmentId === assignmentId) start = e.seq;
    if (isEvent(e, 'assignment.completed') && e.data.assignmentId === assignmentId) end = e.seq;
  }
  if (start === undefined || end === undefined) return undefined;
  return { assignmentId, start, end };
}

export function childrenCompleted(events: readonly EventEnvelope[], tasks: Record<'a' | 'b' | 'c', TaskId>): boolean {
  const done = new Set(
    events.filter((e) => isEvent(e, 'task.completed')).map((e) => (isEvent(e, 'task.completed') ? e.data.taskId : '')),
  );
  return done.has(tasks.a) && done.has(tasks.b) && done.has(tasks.c);
}

/** 2-3 / 2-7 journal Determination: Overlap, sequentially, one in each mission initial. */
export function judgeParallel(events: readonly EventEnvelope[], rootTaskId: TaskId): { notes: string[]; problems: string[] } {
  const notes: string[] = [];
  const problems: string[] = [];
  const tasks = childTasks(events, rootTaskId);
  const ia = workInterval(events, tasks.a);
  const ib = workInterval(events, tasks.b);
  const ic = workInterval(events, tasks.c);
  if (ia === undefined) problems.push('甲没有 initial 干活委派的 started/completed');
  if (ib === undefined) problems.push('乙没有 initial 干活委派的 started/completed');
  if (ic === undefined) problems.push('丙没有 initial 干活委派的 started/completed');
  if (ia !== undefined && ib !== undefined) {
    if (ia.start < ib.end && ib.start < ia.end) notes.push('2-3：甲乙执行区间重叠');
    else problems.push(`2-3：甲乙未重叠（a=${ia.start}-${ia.end} b=${ib.start}-${ib.end}）`);
  }
  if (ia !== undefined && ic !== undefined) {
    if (ic.start > ia.end) notes.push('2-3：丙在甲完成之后开工');
    else problems.push(`2-3：丙未晚于甲（a.end=${ia.end} c.start=${ic.start}）`);
  }

  const initials = events.filter((e) => isEvent(e, 'assignment.created') && e.data.purpose === 'work' && e.data.reason === 'initial');
  for (const taskId of [tasks.a, tasks.b, tasks.c]) {
    const n = initials.filter((e) => isEvent(e, 'assignment.created') && e.data.taskId === taskId).length;
    if (n === 1) notes.push(`2-7：任务 ${taskId} 一条 initial`);
    else problems.push(`2-7：任务 ${taskId} 的 initial 条数为 ${n}`);
  }
  return { notes, problems };
}
