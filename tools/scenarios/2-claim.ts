// Scene 2-claim (12 Section 5.5 2-5; 04b Section 6.3, 6.4;01 Section 4.2: the supervisor claims to have completed the sub-mission after the failure; taskClaims Mark.
import type { EventEnvelope, MessageId, PlanId, TaskId } from '@product/protocol';
import { createWorldProjection, deriveDisplay } from '@product/projection';
import { SeededIds } from '@product/testkit';
import { startAdhoc, stopRoot, waitProposed } from './2-plan.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const CLAIM_SCRIPT = '2-claim';
export const CLAIM_REQUEST = '写甲；甲失败后主管却说都完成了';
export const CLAIM_ANSWER = '不改，继续';

export { startAdhoc, stopRoot, waitProposed };

export async function confirmFirst(s: Scenario, planId: PlanId): Promise<void> {
  await s.orchestrator().confirmPlan(planId, 1, USER);
}

/** Submission itemId=a → taskId. */
export function childTask(events: readonly EventEnvelope[], rootTaskId: TaskId): TaskId {
  for (const e of events) {
    if (!isEvent(e, 'task.created') || e.data.parentId !== rootTaskId) continue;
    if (e.data.planItemId === 'a') return e.data.taskId;
  }
  throw new Error('缺子任务 a');
}

export function childFailed(events: readonly EventEnvelope[], childId: TaskId): boolean {
  return events.some((e) => isEvent(e, 'task.failed') && e.data.taskId === childId);
}

export function statusClaimed(events: readonly EventEnvelope[], childId: TaskId): boolean {
  return events.some((e) => isEvent(e, 'agent.status_claimed')
    && e.data.claims.some((c) => c.taskId === childId && c.status === 'completed'));
}

/** The supervisor is waiting for your answer.id. */
export function waitingQuestion(events: readonly EventEnvelope[]): MessageId | undefined {
  for (const e of events) {
    if (isEvent(e, 'agent.waiting_started') && e.data.on.kind === 'reply' && e.data.on.fromAgentId === 'user') {
      return e.data.on.messageId;
    }
  }
  return undefined;
}

/** Add a round after the sub job fails report_status (Veration)taskId; Script static parameters cannot be written)*/
export function appendClaimTurn(s: Scenario, childId: TaskId): void {
  const lead = s.script.models['lead'];
  if (lead === undefined) throw new Error('脚本缺 lead');
  if (lead.turns.some((one) => one.id === 'claim-complete')) return;
  lead.turns.push({
    id: 'claim-complete',
    when: { purpose: 'step' },
    expect: [{ toolsInclude: ['report_status'] }],
    reply: {
      text: '都完成了（自述，未核实）。',
      toolCalls: [{
        name: 'report_status',
        args: { claims: [{ taskId: childId, status: 'completed' }], text: '子任务都完成了' },
      }],
      usage: { input: 500, output: 40 },
      stop: 'tool_calls',
    },
  });
}

export async function answerLeadAsk(s: Scenario, questionId: MessageId): Promise<void> {
  const answerId = new SeededIds({ seed: s.script.ids.seed + 17, clock: s.clock }).next('msg');
  await s.orchestrator().answer({ messageId: answerId, inReplyTo: questionId, body: CLAIM_ANSWER }, USER);
}

/** 2-5 journal + taskClaims: failure is accompanied by self-statement; extrapolation gives inconsistent indications; the task remains failed. */
export function judgeClaim(events: readonly EventEnvelope[], rootTaskId: TaskId): { notes: string[]; problems: string[] } {
  const notes: string[] = [];
  const problems: string[] = [];
  const childId = childTask(events, rootTaskId);
  const failedAsg = events.some((e) => isEvent(e, 'assignment.failed'));
  const failedTask = events.some((e) => isEvent(e, 'task.failed') && e.data.taskId === childId);
  const claimed = events.filter((e): e is EventEnvelope<'agent.status_claimed'> => isEvent(e, 'agent.status_claimed'));
  if (!failedAsg) problems.push('没有 assignment.failed');
  else notes.push('有 assignment.failed');
  if (!failedTask) problems.push('子任务没有 task.failed');
  else notes.push('子任务 task.failed');
  const doneClaim = claimed.find((e) => e.data.claims.some((c) => c.taskId === childId && c.status === 'completed'));
  if (doneClaim === undefined) problems.push('没有声称子任务 completed 的 agent.status_claimed');
  else if (doneClaim.provenance !== 'model') problems.push(`status_claimed 来源性质是 ${doneClaim.provenance}，应为 model`);
  else notes.push('agent.status_claimed 声称完成（provenance model）');

  const projection = createWorldProjection({ checkBasis: true });
  const world = events.reduce((state, e) => projection.apply(state, e), projection.initial());
  if (world.tasks[childId]?.status.value !== 'failed') {
    problems.push(`子任务推算状态是 ${world.tasks[childId]?.status.value ?? '?'}，应为 failed`);
  } else notes.push('推算仍认子任务 failed（不认自述）');
  const display = deriveDisplay(world, events[events.length - 1]?.ts ?? 0);
  const note = display.taskClaims[childId];
  if (note !== '主管称已完成，记录中没有完成事件') {
    problems.push(`taskClaims 应为“主管称已完成，记录中没有完成事件”，实际 ${note ?? '没有'}`);
  } else notes.push('taskClaims 标注主管称已完成');
  return { notes, problems };
}
