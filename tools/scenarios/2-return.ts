// Scene 2-return (04b Section 6.6; P2-15 Revert to the streamlined software development: B-dependent, and B-returned after completion of A,
// Same amount task.reopened With the new assignment (A)reason reopened- A-and then it's done. - There's no single entry for acceptance.
import type { EventEnvelope, PlanId, TaskId } from '@product/protocol';
import { startAdhoc, stopRoot, waitProposed } from './2-plan.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const RETURN_SCRIPT = '2-return';
export const RETURN_REQUEST = '甲先写，乙依赖甲；乙把甲退回再改';

export { startAdhoc, stopRoot, waitProposed };

export async function confirmFirst(s: Scenario, planId: PlanId): Promise<void> {
  await s.orchestrator().confirmPlan(planId, 1, USER);
}

export function childTasks(events: readonly EventEnvelope[], rootTaskId: TaskId): Record<'a' | 'b', TaskId> {
  const found: Partial<Record<'a' | 'b', TaskId>> = {};
  for (const e of events) {
    if (!isEvent(e, 'task.created') || e.data.parentId !== rootTaskId) continue;
    const item = 'planItemId' in e.data ? e.data.planItemId : undefined;
    if (item === 'a' || item === 'b') found[item] = e.data.taskId;
  }
  if (found.a === undefined || found.b === undefined) {
    throw new Error(`缺子任务：a=${found.a ?? '?'} b=${found.b ?? '?'}`);
  }
  return { a: found.a, b: found.b };
}

function taskSeqs(events: readonly EventEnvelope[], type: 'task.completed' | 'task.failed', taskId: TaskId): number[] {
  return events.filter((e) => isEvent(e, type) && e.data.taskId === taskId).map((e) => e.seq);
}

/** A completed, or B closed or returned: used to end the waiting and avoid hanging back when it did not happen.*/
export function returnOrSettled(events: readonly EventEnvelope[], rootTaskId: TaskId): boolean {
  let tasks: Record<'a' | 'b', TaskId>;
  try {
    tasks = childTasks(events, rootTaskId);
  } catch (error) {
    if (!(error instanceof Error) || !error.message.startsWith('缺子任务：')) throw error;
    return false;
  }
  if (events.some((e) => isEvent(e, 'task.reopened') && e.data.taskId === tasks.a)) return true;
  return taskSeqs(events, 'task.completed', tasks.b).length > 0 || taskSeqs(events, 'task.failed', tasks.b).length > 0;
}

/** After returning, complete A and complete B.*/
export function revisedAndDone(events: readonly EventEnvelope[], rootTaskId: TaskId): boolean {
  let tasks: Record<'a' | 'b', TaskId>;
  try {
    tasks = childTasks(events, rootTaskId);
  } catch (error) {
    if (!(error instanceof Error) || !error.message.startsWith('缺子任务：')) throw error;
    return false;
  }
  const reopened = events.find((e) => isEvent(e, 'task.reopened') && e.data.taskId === tasks.a);
  if (reopened === undefined) return false;
  const aDone = taskSeqs(events, 'task.completed', tasks.a).filter((seq) => seq > reopened.seq);
  const bDone = taskSeqs(events, 'task.completed', tasks.b);
  return aDone.length > 0 && bDone.length > 0;
}

/** 04b Section 6.6: task.reopened → assignment.created (reopened, attempt+1, trigger- I'm pointing back to the same batch.*/
export function judgeReturn(events: readonly EventEnvelope[], rootTaskId: TaskId): { notes: string[]; problems: string[] } {
  const notes: string[] = [];
  const problems: string[] = [];
  let tasks: Record<'a' | 'b', TaskId>;
  try {
    tasks = childTasks(events, rootTaskId);
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
    return { notes, problems };
  }
  notes.push(`子任务 a=${tasks.a} b=${tasks.b}`);

  const reopened = events.find((e) => isEvent(e, 'task.reopened') && e.data.taskId === tasks.a);
  if (reopened === undefined || !isEvent(reopened, 'task.reopened')) {
    problems.push('没有 task.reopened');
    return { notes, problems };
  }
  if (reopened.data.returnCount !== 1) problems.push(`returnCount 是 ${reopened.data.returnCount}，要 1`);
  else notes.push('task.reopened（returnCount=1）');

  const firstDone = taskSeqs(events, 'task.completed', tasks.a).find((seq) => seq < reopened.seq);
  if (firstDone === undefined) problems.push('退回前甲没有完成');
  else notes.push('退回前甲已完成');

  const created = events.find((e) => (
    isEvent(e, 'assignment.created') && e.data.taskId === tasks.a && e.data.reason === 'reopened' && e.seq > reopened.seq
  ));
  if (created === undefined || !isEvent(created, 'assignment.created')) {
    problems.push('没有 reason=reopened 的新委派');
  } else {
    if (created.data.attempt !== 2) problems.push(`新委派 attempt 是 ${created.data.attempt}，要 2`);
    if (created.data.trigger !== reopened.seq) problems.push(`新委派 trigger 是 ${created.data.trigger ?? '-'}，要指向 task.reopened ${reopened.seq}`);
    if (created.data.inheritsFrom === undefined) problems.push('新委派没有 inheritsFrom');
    else notes.push('新委派 reason=reopened，attempt=2，trigger 指向 task.reopened');
  }

  const notice = events.find((e) => isEvent(e, 'message.sent') && e.data.from.kind === 'system' && e.data.kind === 'notice');
  if (notice === undefined || !isEvent(notice, 'message.sent')) problems.push('进行中的下游没有收到系统通知');
  else if (typeof notice.data.summary !== 'string' || !notice.data.summary.includes('被退回')) {
    problems.push('系统通知没写明被退回');
  } else notes.push('下游收到系统通知（被退回）');

  const aAgain = taskSeqs(events, 'task.completed', tasks.a).find((seq) => seq > reopened.seq);
  const bDone = taskSeqs(events, 'task.completed', tasks.b)[0];
  if (aAgain === undefined) problems.push('退回后甲没有再次完成');
  else if (bDone === undefined) problems.push('乙没有完成');
  else if (!(aAgain < bDone)) problems.push('乙在甲改完之前就完成了');
  else notes.push('甲改完之后乙才完成');

  return { notes, problems };
}
