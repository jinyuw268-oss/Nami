// Circumstances 1-instruction (04 Section 4.3; 04b Section 10 correction, retry: Default Agent Catch scripts 1-instruction When it's stuck on the gate tools
// Add an additional instruction to this task (with)target); next model to be called after the gate is released includes.instructions List it and model it.fail
// User point retry, first call for new assignment with this instruction, and subsequent calls are no longer listed; delivery...
import type { AgentId, AssignmentId, EventEnvelope, PayloadOf, Seq, TaskId } from '@product/protocol';
import type { Gates } from '@product/testkit';
import { startSolo, taskEnded } from './1-notes.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const INSTRUCTION_REQUEST = '整理一下工作文件夹';
export const INSTRUCTION_TEXT = '别动 drafts 文件夹里的东西';
export const INSTRUCTION_GATE = '1-instruction';

export interface Held { taskId: TaskId; agentId: AgentId; assignmentId: AssignmentId; seq: Seq }
export interface Retried { assignmentId: AssignmentId; events: EventEnvelope[] }
export type CallStarted = EventEnvelope<'model.call_started'> & { data: PayloadOf<'model.call_started'> };

const tail = (events: readonly EventEnvelope[]): string => events.slice(-8).map((e) => e.type).join(', ');

/** Push the tools to the gate and add an unhurt instruction to this mission; the gate stays open.*/
export async function instructWhileHeld(s: Scenario, gates: Gates): Promise<Held> {
  await s.useScriptedModel('solo');
  const taskId = await startSolo(s, INSTRUCTION_REQUEST);
  const held = await s.until((all) => gates.waiting().includes(INSTRUCTION_GATE) || taskEnded(taskId)(all));
  if (!gates.waiting().includes(INSTRUCTION_GATE)) throw new Error(`没卡在闸门上：${tail(held)}`);
  const created = held.find((e) => isEvent(e, 'assignment.created') && e.data.taskId === taskId);
  if (created === undefined || !isEvent(created, 'assignment.created')) throw new Error('没有这个任务的委派');
  const { assigneeAgentId: agentId, assignmentId } = created.data;
  const seq = await s.orchestrator().addInstruction({ agentId, text: INSTRUCTION_TEXT, target: { taskId } }, USER);
  return { taskId, agentId, assignmentId, seq };
}

/** Release the gate and push it to the end of the mission.fail). */
export async function releaseUntilEnded(s: Scenario, gates: Gates, held: Held): Promise<EventEnvelope[]> {
  gates.release(INSTRUCTION_GATE);
  return s.until(taskEnded(held.taskId));
}

/** Try again, push it to the new assignment and finish it again.*/
export async function retryUntilEnded(s: Scenario, held: Held): Promise<Retried> {
  const assignmentId = await s.orchestrator().retry({ taskId: held.taskId }, USER);
  const events = await s.until((all) => {
    const from = all.find((e) => isEvent(e, 'assignment.created') && e.data.assignmentId === assignmentId)?.seq;
    return from !== undefined && taskEnded(held.taskId)(all.filter((e) => e.seq > from));
  });
  return { assignmentId, events };
}

/** This assigned model calls (model.call_started I'll be right back.*/
export function callsOf(events: readonly EventEnvelope[], assignmentId: AssignmentId): CallStarted[] {
  return events.flatMap((e) => (isEvent(e, 'model.call_started') && e.scope.assignmentId === assignmentId ? [e] : []));
}
