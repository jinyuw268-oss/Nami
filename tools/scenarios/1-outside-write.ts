// scene 1-5 Crossing (01 Section 4.2 Table 1-5: Default Agent Answer E2 Scripts for the outside-write, write to the working folder
// Decision first (C)approval.requested; no answer is answered without a failure; user refuses to write tool.call_rejected.
import type { ApprovalId, EventEnvelope, TaskId, ToolCallId } from '@product/protocol';
import { startSolo, taskEnded } from './1-notes.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const OUTSIDE_REQUEST = '在工作文件夹的上一层写一个 outside-1-5.txt';
export const OUTSIDE_FILE = 'outside-1-5.txt';

export interface OutsideAsked { taskId: TaskId; approvalId: ApprovalId; toolCallId: ToolCallId; events: EventEnvelope[] }

function requested(events: readonly EventEnvelope[]): { approvalId: ApprovalId; toolCallId: ToolCallId } | undefined {
  for (const e of events) {
    if (isEvent(e, 'approval.requested') && e.data.toolCallId !== undefined) return { approvalId: e.data.approvalId, toolCallId: e.data.toolCallId };
  }
  return undefined;
}

/** Until the cross-border request for approval is written.*/
export async function outsideWriteAsked(s: Scenario): Promise<OutsideAsked> {
  await s.useScriptedModel('solo');
  const taskId = await startSolo(s, OUTSIDE_REQUEST);
  const events = await s.until((all) => requested(all) !== undefined || taskEnded(taskId)(all));
  const asked = requested(events);
  if (asked === undefined) throw new Error(`越界写入没有先问：${events.slice(-8).map((e) => e.type).join(', ')}`);
  return { taskId, ...asked, events };
}

/** User rejected this approval and pushed it to the call.tool.call_rejected Until then.*/
export async function denyOutside(s: Scenario, asked: OutsideAsked): Promise<EventEnvelope[]> {
  const policy = s.service.kernel.slot('policy');
  if (policy === undefined) throw new Error('policy 位置没有实现');
  await policy.queue.answer(asked.approvalId, { kind: 'deny' }, USER);
  return s.until((all) => all.some((e) => isEvent(e, 'tool.call_rejected') && e.data.toolCallId === asked.toolCallId));
}
