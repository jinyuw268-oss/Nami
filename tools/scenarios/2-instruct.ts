// Scene 2-instruct (12 Section 5.5 2-13; 04b Section 10.1. Additional instructions to the child mission with objectives
// Next Model Call includes.instructions List its serial number.urgent Just remember on events. Dialogue view.T4 Wait.P2-14.
import type { AgentId, AssignmentId, EventEnvelope, Seq, TaskId } from '@product/protocol';
import { startAdhoc, waitProposed } from './2-plan.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const INSTRUCT_SCRIPT = '2-instruct';
export const INSTRUCT_REQUEST = '写一个小页面';
export const INSTRUCT_GATE = '2-instruct';
export const INSTRUCT_TEXT = '把标题改短';

export async function reachGatedChild(s: Scenario): Promise<{
  rootTaskId: TaskId; taskId: TaskId; agentId: AgentId; assignmentId: AssignmentId;
}> {
  await s.useScriptedModel('lead');
  const rootTaskId = await startAdhoc(s, INSTRUCT_REQUEST);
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
  if (created === undefined || !isEvent(created, 'assignment.created')) throw new Error('没有干活委派');
  return { rootTaskId, taskId: created.data.taskId, agentId: created.data.assigneeAgentId, assignmentId };
}

/** Write an "immediate" instruction to this assignment. The tools are still in the gate. There's no ongoing model call.urgent Marks only.*/
export async function instructChild(s: Scenario, agentId: AgentId, assignmentId: AssignmentId): Promise<Seq> {
  return s.orchestrator().addInstruction({
    agentId, text: INSTRUCT_TEXT, target: { assignmentId }, urgent: true,
  }, USER);
}

/** 2-13 journal: Indicts to be targeted and urgent;the model after this assignment calls for serial numbers includes.instructions. */
export function judgeInstruct(
  events: readonly EventEnvelope[], assignmentId: AssignmentId, seq: Seq,
): { notes: string[]; problems: string[] } {
  const notes: string[] = [];
  const problems: string[] = [];
  const added = events.find((e) => e.seq === seq);
  if (added === undefined || !isEvent(added, 'intervention.instruction_added')) problems.push('没有 intervention.instruction_added');
  else if (!('assignmentId' in added.data.target) || added.data.target.assignmentId !== assignmentId) {
    problems.push('指示没有指向这个委派');
  } else if (added.data.urgent !== true) problems.push('urgent 没有记在事件上');
  else notes.push('指示带目标，urgent 已记下');

  const call = events.find((e) => (
    isEvent(e, 'model.call_started') && e.seq > seq && e.scope.assignmentId === assignmentId
    && e.data.input.includes.instructions.includes(seq)
  ));
  if (call === undefined) problems.push('下一次模型调用的 includes.instructions 没有这条指示');
  else notes.push('下一次模型调用列入了这条指示');
  return { notes, problems };
}
