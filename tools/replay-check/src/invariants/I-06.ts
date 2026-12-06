// I-06 先确认后开工（01 第 10 节；04b 第 4 节、第 19 节第 2 条；11 第 6.2 节）：由方案项产生的任务（task.created 带 planId、planItemId），
// 第一条 assignment.started 晚于对应的 plan.confirmed；对应的是按修订号第一次包含这一项的那次确认，修订新增的项不算更早那次。
// 一版有哪些项取 plan.proposed、plan.revised 的 items（改后的全份）。开工时之前的确认里没有一次包含这一项，就是先开工后确认，或根本没确认。
// 部分导出：看不到方案的 plan.proposed，就不知道各版有哪些项，这个方案的任务不查。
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
