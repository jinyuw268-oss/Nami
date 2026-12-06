// "When you're dealing with it," (07, section 8.1): from the state of the world, no one is left. Compare tools and interfaces with the same.
// (a) Approval, pending confirmation of the programme, and the questions asked and not answered, in the order in which they were sent, are expected to wait as long as possible;
// Restart interrupted root, error or stopped task in order of serial number. Text written without the model.
import type { ApprovalId, EpochMs, MessageId, PlanId, TaskId } from '@product/protocol';
import type { WorldState } from '../world.js';
import { sortedValues } from '../rules/core.js';

export type InboxItem =
  | { kind: 'approval'; approvalId: ApprovalId; since: EpochMs }
  | { kind: 'plan'; planId: PlanId; revision: number; since: EpochMs }
  | { kind: 'question'; messageId: MessageId; since: EpochMs }
  | { kind: 'interrupted'; rootTaskId: TaskId }
  | { kind: 'task'; taskId: TaskId; status: 'failed' | 'stopped' };

interface Timed { item: InboxItem; since: EpochMs; seq: number }
interface Later { item: InboxItem; seq: number }

const OPEN_APPROVAL: ReadonlySet<string> = new Set(['reviewing', 'pending']);

/** Approval, programme, questions by time of issuance; the rest by serial number... same time and serial number, with results unchanged from the order of the object key.*/
export function inboxItems(world: WorldState): InboxItem[] {
  const timed: Timed[] = [];
  for (const approval of sortedValues(world.approvals)) {
    if (!OPEN_APPROVAL.has(approval.status.value)) continue;
    timed.push({
      item: { kind: 'approval', approvalId: approval.approvalId, since: approval.requestedAt },
      since: approval.requestedAt, seq: approval.requestedSeq,
    });
  }
  for (const plan of sortedValues(world.plans)) {
    if (plan.status.value !== 'awaiting_confirmation') continue;
    const since = plan.status.since;
    const seq = plan.status.basis[0] ?? 0;
    timed.push({ item: { kind: 'plan', planId: plan.planId, revision: plan.latest.value.revision, since }, since, seq });
  }
  for (const message of sortedValues(world.messages)) {
    if (message.kind !== 'question' || message.to.kind !== 'user' || message.status.value !== 'pending') continue;
    timed.push({ item: { kind: 'question', messageId: message.messageId, since: message.ts }, since: message.ts, seq: message.seq });
  }
  timed.sort((a, b) => a.since - b.since || a.seq - b.seq);

  const later: Later[] = [];
  for (const task of sortedValues(world.tasks)) {
    const status = task.status.value;
    if (task.parentId === null && status === 'paused' && task.root?.paused.value === 'interrupted') {
      later.push({ item: { kind: 'interrupted', rootTaskId: task.taskId }, seq: task.seq });
      continue;
    }
    if (status === 'failed' || status === 'stopped') later.push({ item: { kind: 'task', taskId: task.taskId, status }, seq: task.seq });
  }
  later.sort((a, b) => a.seq - b.seq);
  return [...timed.map((entry) => entry.item), ...later.map((entry) => entry.item)];
}
