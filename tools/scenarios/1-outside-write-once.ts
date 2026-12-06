// The half of the approval of scene 1-5 (06 Section 3.2): Default Agent Catch scripts 1-outside-write-once, write to the work folder.
// First question first; user point "only this time" and this time, the line called over is one more border.onceWritable, sandbox Still.enforce Write the papers.
// The model goes on to write another file outside the work folder: that one time no.onceWritable I can't write it.
// You want to open it with fileWorker: Document writing away FileWorkerExecutor One-time work process (A/AC.254/L.11)sandbox Still.enforce) No longer directly from the current machine service process.
// Next time you cross the border, you ask first, and you won't start.onceWritable Time denied_by_sandbox It's still covered by the execution of the component's own tests.
import type { ApprovalId, EventEnvelope, TaskId, ToolCallId } from '@product/protocol';
import { startSolo, taskEnded } from './1-notes.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const ONCE_SCRIPT = '1-outside-write-once';
export const ONCE_REQUEST = '在工作文件夹的上一层先后写 outside-once-a.txt 和 outside-once-b.txt';
export const ONCE_FILE = 'outside-once-a.txt';
export const AGAIN_FILE = 'outside-once-b.txt';

export interface OutsideOnceAsked { taskId: TaskId; approvalId: ApprovalId; toolCallId: ToolCallId; events: EventEnvelope[] }

function requested(events: readonly EventEnvelope[]): { approvalId: ApprovalId; toolCallId: ToolCallId } | undefined {
  for (const e of events) {
    if (isEvent(e, 'approval.requested') && e.data.toolCallId !== undefined) return { approvalId: e.data.approvalId, toolCallId: e.data.toolCallId };
  }
  return undefined;
}

/** Until the first cross-border request for approval is written.*/
export async function outsideOnceAsked(s: Scenario): Promise<OutsideOnceAsked> {
  await s.useScriptedModel('solo');
  const taskId = await startSolo(s, ONCE_REQUEST);
  const events = await s.until((all) => requested(all) !== undefined || taskEnded(taskId)(all));
  const asked = requested(events);
  if (asked === undefined) throw new Error(`越界写入没有先问：${events.slice(-8).map((e) => e.type).join(', ')}`);
  return { taskId, ...asked, events };
}

/** Users say "only this time."*/
export async function approveOnce(s: Scenario, asked: OutsideOnceAsked): Promise<void> {
  const policy = s.service.kernel.slot('policy');
  if (policy === undefined) throw new Error('policy 位置没有实现');
  await policy.queue.answer(asked.approvalId, { kind: 'approve', scope: 'once' }, USER);
}
