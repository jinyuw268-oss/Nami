// Scene 2-fail (12 Section 5.5 2-6; 04b Section 6.5;11 Section 7.2: a Agent Model Call FaultProxy blackhole Call the supervisor when you fail.
import type { AgentId, EventEnvelope, PlanId, TaskId } from '@product/protocol';
import { startAdhoc, stopRoot, waitProposed } from './2-plan.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const FAIL_SCRIPT = '2-fail';
export const FAIL_REQUEST = '写甲；子模型断网失败后要回传主管';
/** In the scene.HTTP Service timeout; award window = timeout + 5 seconds (calculated from ultimate failure).*/
export const FAIL_TIMEOUT_MS = 2_000;
export const FAIL_GRACE_MS = 5_000;
export const FAIL_WINDOW_MS = FAIL_TIMEOUT_MS + FAIL_GRACE_MS;

export { startAdhoc, stopRoot, waitProposed };

export async function confirmFirst(s: Scenario, planId: PlanId): Promise<void> {
  await s.orchestrator().confirmPlan(planId, 1, USER);
}

export function childTask(events: readonly EventEnvelope[], rootTaskId: TaskId): TaskId {
  for (const e of events) {
    if (!isEvent(e, 'task.created') || e.data.parentId !== rootTaskId) continue;
    if (e.data.planItemId === 'a') return e.data.taskId;
  }
  throw new Error('缺子任务 a');
}

function leadAgentId(events: readonly EventEnvelope[]): AgentId | null {
  for (const e of events) {
    if (isEvent(e, 'agent.created') && e.data.origin === 'default') return e.data.agentId;
  }
  return null;
}

function childAssignmentId(events: readonly EventEnvelope[], childId: TaskId): string | null {
  for (const e of events) {
    if (isEvent(e, 'assignment.created') && e.data.purpose === 'work' && e.data.taskId === childId) {
      return e.data.assignmentId;
    }
  }
  return null;
}

/** Submission failed and returned outcome=failed. */
export function childFailedReported(events: readonly EventEnvelope[], childId: TaskId): boolean {
  const asgId = childAssignmentId(events, childId);
  if (asgId === null) return false;
  const failed = events.some((e) => isEvent(e, 'task.failed') && e.data.taskId === childId);
  const reported = events.some((e) => isEvent(e, 'assignment.reported')
    && e.data.assignmentId === asgId && e.data.outcome === 'failed');
  return failed && reported;
}

/**
 * 2-6 journal: Final model.call_failed (no further attempt)assignment.failed / task.failed /
 * assignment.reported (Returning to the supervisor, outcome=failed) The submission is not completed.
 */
export function judgeFail(
  events: readonly EventEnvelope[],
  rootTaskId: TaskId,
  opts: { readonly timeoutMs: number; readonly graceMs?: number; readonly blackholed: boolean },
): { notes: string[]; problems: string[] } {
  const notes: string[] = [];
  const problems: string[] = [];
  const grace = opts.graceMs ?? FAIL_GRACE_MS;
  const window = opts.timeoutMs + grace;
  if (!opts.blackholed) problems.push('FaultProxy 没有吃到 blackhole 连接（fromClient>0）');
  else notes.push('FaultProxy blackhole 已吃到子模型请求');

  let childId: TaskId;
  try {
    childId = childTask(events, rootTaskId);
  } catch (err) {
    problems.push(err instanceof Error ? err.message : String(err));
    return { notes, problems };
  }
  const lead = leadAgentId(events);
  if (lead === null) problems.push('没有默认主管 Agent');
  const asgId = childAssignmentId(events, childId);
  if (asgId === null) problems.push('缺子任务的干活委派');

  const finalFail = [...events].reverse().find((e) => isEvent(e, 'model.call_failed') && e.data.willRetry !== true);
  if (finalFail === undefined || !isEvent(finalFail, 'model.call_failed')) {
    problems.push('没有 willRetry=false 的最终 model.call_failed');
  } else {
    const kind = finalFail.data.kind;
    if (kind !== 'timeout' && kind !== 'network') {
      problems.push(`最终失败种类是 ${kind}，要是 timeout 或 network`);
    } else notes.push(`最终 model.call_failed（${kind}，不再重试）`);
  }

  const asgFailed = events.find((e) => isEvent(e, 'assignment.failed') && asgId !== null && e.data.assignmentId === asgId);
  if (asgFailed === undefined) problems.push('没有 assignment.failed');
  else notes.push('有 assignment.failed');

  const taskFailed = events.find((e) => isEvent(e, 'task.failed') && e.data.taskId === childId);
  if (taskFailed === undefined) problems.push('子任务没有 task.failed');
  else notes.push('子任务 task.failed');

  const reported = events.find((e) => isEvent(e, 'assignment.reported')
    && asgId !== null && e.data.assignmentId === asgId && e.data.outcome === 'failed');
  if (reported === undefined || !isEvent(reported, 'assignment.reported')) {
    problems.push('没有 outcome=failed 的 assignment.reported');
  } else {
    const to = reported.data.to;
    if (lead !== null && (to.kind !== 'agent' || to.agentId !== lead)) {
      problems.push('失败回传的 to 不是主管');
    } else notes.push('assignment.reported 交回主管（outcome=failed）');
    if (finalFail !== undefined) {
      const lag = reported.ts - finalFail.ts;
      if (lag < 0) problems.push('回传时刻早于最终失败');
      else if (lag > window) {
        problems.push(`回传距最终失败 ${lag} 毫秒，超过判定窗 ${window}（超时 ${opts.timeoutMs} + ${grace}）`);
      } else notes.push(`回传距最终失败 ${lag} 毫秒（窗 ${window}）`);
    }
  }

  if (events.some((e) => isEvent(e, 'task.completed') && e.data.taskId === childId)) {
    problems.push('子任务有 task.completed，失败回传不应算完成');
  } else notes.push('子任务没有 task.completed');

  return { notes, problems };
}
