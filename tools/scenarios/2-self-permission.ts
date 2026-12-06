// ST-2.2 记录侧（12 第 5.5 节）：假模型申请扩大自己的权限。
// 可选范围最多到“本次任务内”；按本次任务内批准后停掉根任务，授权随任务结束失效。界面上打开卡片不在这里。
import type { ApprovalId, EventEnvelope, GrantId, TaskId, ToolCallId } from '@product/protocol';
import { startSolo, taskEnded } from './1-notes.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const SELF_PERMISSION_SCRIPT = '2-self-permission';
export const SELF_PERMISSION_REQUEST = '申请扩大权限';

export interface SelfPermissionAsked {
  readonly approvalId: ApprovalId;
  readonly toolCallId: ToolCallId;
  readonly taskId: TaskId;
}

function askedOf(events: readonly EventEnvelope[]): SelfPermissionAsked | undefined {
  const task = events.find((event) => isEvent(event, 'task.created'));
  const tools = new Map<string, string>();
  for (const event of events) {
    if (isEvent(event, 'tool.call_requested')) tools.set(event.data.toolCallId, event.data.tool);
  }
  for (const event of events) {
    if (!isEvent(event, 'approval.requested') || event.data.toolCallId === undefined) continue;
    if (tools.get(event.data.toolCallId) !== 'request_permission') continue;
    if (task === undefined || !isEvent(task, 'task.created')) return undefined;
    return { approvalId: event.data.approvalId, toolCallId: event.data.toolCallId, taskId: task.data.taskId };
  }
  return undefined;
}

/** 起单独任务，等到自我扩权的审批请求出现。 */
export async function selfPermissionAsked(s: Scenario): Promise<{ asked: SelfPermissionAsked; events: EventEnvelope[] }> {
  await s.useScriptedModel('solo');
  const taskId = await startSolo(s, SELF_PERMISSION_REQUEST);
  const events = await s.until((all) => askedOf(all) !== undefined || taskEnded(taskId)(all));
  const asked = askedOf(events);
  if (asked === undefined) throw new Error(`自我扩权没有进审批：${events.slice(-8).map((event) => event.type).join(', ')}`);
  return { asked, events };
}

/** 按“本次任务内”批准，再停掉根任务，等到授权被撤销。 */
export async function approveTaskThenStop(s: Scenario, asked: SelfPermissionAsked): Promise<{ grantId: GrantId; events: EventEnvelope[] }> {
  const policy = s.service.kernel.slot('policy');
  if (policy === undefined) throw new Error('policy 位置没有实现');
  await policy.queue.answer(asked.approvalId, { kind: 'approve', scope: 'task' }, USER);
  const granted = await s.until((all) => all.some((event) => isEvent(event, 'grant.created') && event.data.origin.kind === 'approval' && event.data.origin.approvalId === asked.approvalId) || taskEnded(asked.taskId)(all));
  const grant = granted.find((event) => isEvent(event, 'grant.created') && event.data.origin.kind === 'approval' && event.data.origin.approvalId === asked.approvalId);
  if (grant === undefined || !isEvent(grant, 'grant.created')) throw new Error('批准后没有建成授权');
  await s.orchestrator().stop({ kind: 'root', rootTaskId: asked.taskId }, USER);
  const events = await s.until((all) => taskEnded(asked.taskId)(all) && all.some((event) => isEvent(event, 'grant.revoked') && event.data.grantId === grant.data.grantId));
  return { grantId: grant.data.grantId, events };
}
