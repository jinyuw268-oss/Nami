// 场景 1-5 的批准那一半（06 第 3.2 节）：默认 Agent 接脚本 1-outside-write-once，往工作文件夹外写。
// 第一次先问；用户点“只这一次·批准”之后，这次调用的边界多一条 onceWritable，sandbox 仍是 enforce，文件写出去。
// 模型接着再写另一个工作文件夹外的文件：那一次没有 onceWritable，又先问，写不进去。
// 打开时要带 fileWorker：文件写入走 FileWorkerExecutor 的一次性工作进程（sandbox 仍是 enforce），不再由本机服务进程直接写。
// 下一次越界写仍先问、不会开始执行。沙箱里不带 onceWritable 时 denied_by_sandbox 仍由执行部件自己的测试覆盖。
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

/** 推到第一次越界写入的审批请求写下为止。 */
export async function outsideOnceAsked(s: Scenario): Promise<OutsideOnceAsked> {
  await s.useScriptedModel('solo');
  const taskId = await startSolo(s, ONCE_REQUEST);
  const events = await s.until((all) => requested(all) !== undefined || taskEnded(taskId)(all));
  const asked = requested(events);
  if (asked === undefined) throw new Error(`越界写入没有先问：${events.slice(-8).map((e) => e.type).join(', ')}`);
  return { taskId, ...asked, events };
}

/** 用户对这次审批点“只这一次·批准”。 */
export async function approveOnce(s: Scenario, asked: OutsideOnceAsked): Promise<void> {
  const policy = s.service.kernel.slot('policy');
  if (policy === undefined) throw new Error('policy 位置没有实现');
  await policy.queue.answer(asked.approvalId, { kind: 'approve', scope: 'once' }, USER);
}
