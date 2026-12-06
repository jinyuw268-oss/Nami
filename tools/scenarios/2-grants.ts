// 场景 2-11 授权范围（12 第 5.5 节；05 第 6.2、6.3、6.5 节）：solo 根任务越界写。
// 本次任务内：同路径本任务第二次不再问，根任务结束后失效（grant.revoked reason=task_ended），下一任务再问。
// 以后都：新任务也不再问；PolicyAdmin.revokeGrant 后下一任务再问。界面授权页等 P2-14。
import type { ApprovalId, EventEnvelope, GrantId, TaskId, ToolCallId } from '@product/protocol';
import { taskEnded } from './1-notes.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const GRANTS_SCRIPT = '2-grants';
export const GRANTS_FILE = 'outside-grants.txt';
export const TASK_A = '任务甲：把 outside-grants.txt 写到工作文件夹外，写两次';
export const TASK_B = '任务乙：再把 outside-grants.txt 写到工作文件夹外一次';
export const TASK_C = '任务丙：又把 outside-grants.txt 写到工作文件夹外一次';
export const TASK_D = '任务丁：撤销后把 outside-grants.txt 写到工作文件夹外一次';

export interface Asked {
  taskId: TaskId;
  approvalId: ApprovalId;
  toolCallId: ToolCallId;
  events: EventEnvelope[];
}

function latestAsk(events: readonly EventEnvelope[], afterSeq = 0): { approvalId: ApprovalId; toolCallId: ToolCallId; seq: number } | undefined {
  let found: { approvalId: ApprovalId; toolCallId: ToolCallId; seq: number } | undefined;
  for (const e of events) {
    if (e.seq <= afterSeq) continue;
    if (isEvent(e, 'approval.requested') && e.data.toolCallId !== undefined) {
      found = { approvalId: e.data.approvalId, toolCallId: e.data.toolCallId, seq: e.seq };
    }
  }
  return found;
}

function policy() {
  return (s: Scenario) => {
    const slot = s.service.kernel.slot('policy');
    if (slot === undefined) throw new Error('policy 位置没有实现');
    return slot;
  };
}

/** 推到下一次越界写入的审批请求。 */
export async function nextOutsideAsk(s: Scenario, taskId: TaskId, afterSeq = 0): Promise<Asked> {
  const events = await s.until((all) => latestAsk(all, afterSeq) !== undefined || taskEnded(taskId)(all));
  const asked = latestAsk(events, afterSeq);
  if (asked === undefined) throw new Error(`越界写入没有先问：${events.slice(-8).map((e) => e.type).join(', ')}`);
  return { taskId, approvalId: asked.approvalId, toolCallId: asked.toolCallId, events };
}

export async function approveScope(
  s: Scenario, asked: Asked, scope: 'task' | 'always',
): Promise<{ grantId: GrantId; events: EventEnvelope[] }> {
  await policy()(s).queue.answer(asked.approvalId, { kind: 'approve', scope }, USER);
  // grant.created 的 corr 是 toolCallId（queue.answer），不是 approvalId
  const events = await s.until((all) => all.some((e) => isEvent(e, 'grant.created') && e.corr === asked.toolCallId)
    && all.some((e) => (isEvent(e, 'tool.call_finished') || isEvent(e, 'tool.call_failed')) && e.data.toolCallId === asked.toolCallId));
  const created = events.find((e) => isEvent(e, 'grant.created') && e.corr === asked.toolCallId);
  if (created === undefined || !isEvent(created, 'grant.created')) throw new Error('批准后没有 grant.created');
  return { grantId: created.data.grantId, events };
}

/** 本任务内第二次写：应直接放行（allow.grant），不再发审批。 */
export async function secondWriteAllowed(s: Scenario, first: Asked): Promise<EventEnvelope[]> {
  return s.until((all) => {
    const decided = all.find((e) => isEvent(e, 'policy.decided') && e.data.toolCallId !== first.toolCallId
      && e.data.decision === 'allow' && e.data.rule === 'allow.grant');
    const askedAgain = all.some((e) => isEvent(e, 'approval.requested') && e.data.toolCallId !== undefined && e.data.toolCallId !== first.toolCallId);
    return decided !== undefined || askedAgain || taskEnded(first.taskId)(all);
  });
}

export async function revokeGrant(s: Scenario, grantId: GrantId): Promise<void> {
  await policy()(s).admin.revokeGrant(grantId, USER);
}
