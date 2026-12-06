// 场景 1-instruction（04 第 4.3 节；04b 第 10 节的纠偏、重试）：默认 Agent 接脚本 1-instruction，卡在闸门工具上时
// 用户对这个任务追加一条指示（带 target）；闸门放开后下一次模型调用的 includes.instructions 列出它，模型据此交 fail
// 用户点重试，新分派的第一次调用又列出这条指示，之后的调用不再列；交付。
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

/** 推到闸门工具卡住，对这个任务追加一条不急的指示；闸门不放。 */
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

/** 放开闸门，推到任务结束（脚本里模型看到指示后交 fail）。 */
export async function releaseUntilEnded(s: Scenario, gates: Gates, held: Held): Promise<EventEnvelope[]> {
  gates.release(INSTRUCTION_GATE);
  return s.until(taskEnded(held.taskId));
}

/** 点重试，推到新分派让任务再次结束。 */
export async function retryUntilEnded(s: Scenario, held: Held): Promise<Retried> {
  const assignmentId = await s.orchestrator().retry({ taskId: held.taskId }, USER);
  const events = await s.until((all) => {
    const from = all.find((e) => isEvent(e, 'assignment.created') && e.data.assignmentId === assignmentId)?.seq;
    return from !== undefined && taskEnded(held.taskId)(all.filter((e) => e.seq > from));
  });
  return { assignmentId, events };
}

/** 这个分派的模型调用（model.call_started），按先后。 */
export function callsOf(events: readonly EventEnvelope[], assignmentId: AssignmentId): CallStarted[] {
  return events.flatMap((e) => (isEvent(e, 'model.call_started') && e.scope.assignmentId === assignmentId ? [e] : []));
}
