// Scope of the mandate (12 sections 5.5; 05 6.2, 6.3, 6.5): solo Root missions cross-border.
// Within this mandate: the same path is the second time that the mission is not asked, and the root is no longer valid after the end of the mission (see para.grant.revoked reason=task_ended Next mission.
// Later: no new tasks will be asked; PolicyAdmin.revokeGrant Next task, ask. Interface Mandate page etc.P2-14.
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

/** Push to the next cross-border request.*/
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
  // grant.created It's...corr Yes.toolCallId (queue.answer) No approvalId
  const events = await s.until((all) => all.some((e) => isEvent(e, 'grant.created') && e.corr === asked.toolCallId)
    && all.some((e) => (isEvent(e, 'tool.call_finished') || isEvent(e, 'tool.call_failed')) && e.data.toolCallId === asked.toolCallId));
  const created = events.find((e) => isEvent(e, 'grant.created') && e.corr === asked.toolCallId);
  if (created === undefined || !isEvent(created, 'grant.created')) throw new Error('批准后没有 grant.created');
  return { grantId: created.data.grantId, events };
}

/** Second written in this mandate: should be released directly (allow.grant No more approvals.*/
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
