// 场景 1-5 越界（01 第 4.2 节表里的 1-5）：默认 Agent 接 E2 的脚本 1-outside-write，往工作文件夹外写
// 判定先问（approval.requested）；没人回答时一直等，任务不失败；用户拒绝后写 tool.call_rejected。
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

/** 推到越界写入的审批请求写下为止。 */
export async function outsideWriteAsked(s: Scenario): Promise<OutsideAsked> {
  await s.useScriptedModel('solo');
  const taskId = await startSolo(s, OUTSIDE_REQUEST);
  const events = await s.until((all) => requested(all) !== undefined || taskEnded(taskId)(all));
  const asked = requested(events);
  if (asked === undefined) throw new Error(`越界写入没有先问：${events.slice(-8).map((e) => e.type).join(', ')}`);
  return { taskId, ...asked, events };
}

/** 用户拒绝这次审批，推到这个调用写下 tool.call_rejected 为止。 */
export async function denyOutside(s: Scenario, asked: OutsideAsked): Promise<EventEnvelope[]> {
  const policy = s.service.kernel.slot('policy');
  if (policy === undefined) throw new Error('policy 位置没有实现');
  await policy.queue.answer(asked.approvalId, { kind: 'deny' }, USER);
  return s.until((all) => all.some((e) => isEvent(e, 'tool.call_rejected') && e.data.toolCallId === asked.toolCallId));
}
