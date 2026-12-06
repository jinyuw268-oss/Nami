// Scene 2-reassign (12 Section 5.5 2-12; 04b Section 10.2: Ongoing sub-tasks to new Agent.
// Original reassignment cancelled, new assignment reason=reassigned;does not write task.updated. Task View T4 Wait.P2-14.
import type { AgentId, EventEnvelope, TaskId } from '@product/protocol';
import { startAdhoc, waitProposed } from './2-plan.js';
import { settles } from './2-pause.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const REASSIGN_SCRIPT = '2-reassign';
export const REASSIGN_REQUEST = '写一个小页面';
export const REASSIGN_GATE = '2-reassign';

export async function reachRunningChild(s: Scenario): Promise<{ rootTaskId: TaskId; taskId: TaskId; fromAgentId: AgentId }> {
  await s.useScriptedModel('lead');
  const rootTaskId = await startAdhoc(s, REASSIGN_REQUEST);
  const { planId } = await waitProposed(s);
  await s.orchestrator().confirmPlan(planId, 1, USER);
  const events = await s.until((all) => {
    const asked = all.find((e) => isEvent(e, 'tool.call_requested') && e.data.tool === 'test_gate');
    return asked !== undefined && isEvent(asked, 'tool.call_requested')
      && all.some((e) => isEvent(e, 'tool.call_started') && e.data.toolCallId === asked.data.toolCallId);
  });
  const asked = events.find((e) => isEvent(e, 'tool.call_requested') && e.data.tool === 'test_gate');
  const assignmentId = asked?.scope.assignmentId;
  if (asked === undefined || !isEvent(asked, 'tool.call_requested') || assignmentId === undefined) {
    throw new Error('没有等到 test_gate 开始');
  }
  const created = events.find((e) => isEvent(e, 'assignment.created') && e.data.assignmentId === assignmentId);
  if (created === undefined || !isEvent(created, 'assignment.created')) throw new Error('没有原来的干活委派');
  return { rootTaskId, taskId: created.data.taskId, fromAgentId: created.data.assigneeAgentId };
}

/** Renumbering in progress to new Agent The re-assignment is waiting for the running vehicle to be stopped, so push the fake clock and wait for it to return.*/
export async function reassignToNew(s: Scenario, taskId: TaskId, fromAgentId: AgentId): Promise<void> {
  const running = s.orchestrator().reassign({
    taskId, fromAgentId, carryOver: 'none',
    to: {
      name: '接手', role: { title: '实现', duties: '接着写页面' },
      modelRef: { providerId: 'scripted', modelId: 'worker-next' }, layers: ['fs'],
    },
  }, USER);
  await settles(s, running, '改派');
}

/** 2-12 journal: Reassigned chain, original assignment cancelled, new assignment given toAgentId No, I don't.task.updated. */
export function judgeReassign(
  events: readonly EventEnvelope[], taskId: TaskId,
): { notes: string[]; problems: string[] } {
  const notes: string[] = [];
  const problems: string[] = [];
  const reassigned = events.find((e) => isEvent(e, 'intervention.reassigned') && e.data.taskId === taskId);
  if (reassigned === undefined || !isEvent(reassigned, 'intervention.reassigned')) problems.push('没有 intervention.reassigned');
  else if (!reassigned.data.newAgent) problems.push('这次应改给新 Agent');
  else notes.push('有 intervention.reassigned（newAgent）');

  const cancelled = events.find((e) => isEvent(e, 'assignment.cancelled') && e.data.reason === 'reassigned');
  if (cancelled === undefined) problems.push('没有 assignment.cancelled（reassigned）');
  else notes.push('原委派已取消（reassigned）');

  const created = events.find((e) => (
    isEvent(e, 'assignment.created') && e.data.taskId === taskId && e.data.reason === 'reassigned'
  ));
  if (created === undefined || !isEvent(created, 'assignment.created')) problems.push('没有新的 assignment.created（reassigned）');
  else if (reassigned !== undefined && isEvent(reassigned, 'intervention.reassigned') && created.data.assigneeAgentId !== reassigned.data.toAgentId) {
    problems.push('新委派不是 toAgentId');
  } else if (reassigned !== undefined && created.data.trigger !== reassigned.seq) {
    problems.push('新委派的 trigger 没有指向 intervention.reassigned');
  } else notes.push('新委派交给 toAgentId');

  if (events.some((e) => e.type === 'task.updated')) problems.push('用户改派不应写 task.updated');
  else notes.push('没有 task.updated');
  return { notes, problems };
}
