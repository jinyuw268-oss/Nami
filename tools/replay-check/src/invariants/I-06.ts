// I-06 Confirm and start work (Section 10 of 01; 04b Section 4, Section 19, Article 2;11 Section 6.2: Mandates arising from programme (Section 19)task.created- Yeah.planId, planItemId),
// Article I assignment.started Later than the corresponding one.plan.confirmed; the amendment is not the earlier one, as the revision number first included this item.
// Which items are taken in the first edition?plan.proposed, plan.revised It's...items Not one confirmation before the start of work contains this item, either first, then, or at all.
// Partially exported: no plan is visible plan.proposed I don't know what's in the editions, but the program's mission is not to be checked.
import { isPlainObject, type EventEnvelope, type Seq } from '@product/protocol';
import type { InvariantCheck } from '../../invariant.js';
import type { Violation } from '../../verify-report.js';
import { field, seqField, text } from './lookup.js';

interface Plan { revisions: Map<number, ReadonlySet<string>>; confirmations: { seq: Seq; revision: number }[] }

function itemIds(event: EventEnvelope): ReadonlySet<string> {
  const items = field(event, 'items');
  const ids = new Set<string>();
  if (!Array.isArray(items)) return ids;
  for (const item of items as readonly unknown[]) {
    if (isPlainObject(item) && typeof item['itemId'] === 'string') ids.add(item['itemId']);
  }
  return ids;
}

export const invariant: InvariantCheck = {
  id: 'I-06',
  check(record) {
    const plans = new Map<string, Plan>();
    const items = new Map<string, { planId: string; itemId: string }>();
    const taskOf = new Map<string, string>();
    const started = new Set<string>();
    const violations: Violation[] = [];
    let checked = 0;
    for (const event of record.events) {
      const planId = text(event, 'planId');
      const revision = seqField(event, 'revision');
      if ((event.type === 'plan.proposed' || event.type === 'plan.revised') && planId !== undefined && revision !== undefined) {
        if (event.type === 'plan.proposed' && !plans.has(planId)) plans.set(planId, { revisions: new Map(), confirmations: [] });
        plans.get(planId)?.revisions.set(revision, itemIds(event));
      } else if (event.type === 'plan.confirmed' && planId !== undefined && revision !== undefined) {
        plans.get(planId)?.confirmations.push({ seq: event.seq, revision });
      } else if (event.type === 'task.created' && field(event, 'parentId') !== null) {
        const taskId = text(event, 'taskId');
        const itemId = text(event, 'planItemId');
        if (taskId !== undefined && planId !== undefined && itemId !== undefined) items.set(taskId, { planId, itemId });
      } else if (event.type === 'assignment.created') {
        const id = text(event, 'assignmentId');
        const taskId = text(event, 'taskId');
        if (id !== undefined && taskId !== undefined) taskOf.set(id, taskId);
      } else if (event.type === 'assignment.started') {
        const taskId = taskOf.get(text(event, 'assignmentId') ?? '');
        const item = taskId === undefined ? undefined : items.get(taskId);
        const plan = item === undefined ? undefined : plans.get(item.planId);
        if (taskId === undefined || item === undefined || plan === undefined || started.has(taskId)) continue;
        started.add(taskId);
        checked += 1;
        if (plan.confirmations.some((c) => plan.revisions.get(c.revision)?.has(item.itemId) === true)) continue;
        violations.push({
          seq: event.seq, message: `任务 ${taskId}（方案 ${item.planId} 的 ${item.itemId}）开工时还没有包含这一项的 plan.confirmed`,
          basis: plan.confirmations.map((c) => c.seq),
        });
      }
    }
    return { checked, violations };
  },
};
