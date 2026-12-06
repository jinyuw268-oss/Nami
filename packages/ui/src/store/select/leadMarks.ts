// 任务卡片上的「主管中途加/删/改了 · 第 r 版」（07 第 6.1 节）。
// r 只取 by 为 lead 的 plan.confirmed。改了只认负责人或依赖；你自己的修订不标。
import type { TextField } from '@product/protocol';
import type { PlanFact } from './planCard.js';

export interface LeadMark {
  readonly itemId: string;
  readonly title: TextField;
  readonly kind: 'added' | 'removed' | 'changed';
  readonly revision: number;
  readonly reason?: TextField;
  readonly column: number;
}

const TOUCH = new Set(['assignee', 'dependsOn']);

function depth(itemId: string, depends: ReadonlyMap<string, readonly string[]>, memo: Map<string, number>): number {
  const known = memo.get(itemId);
  if (known !== undefined) return known;
  memo.set(itemId, 0);
  let next = 0;
  for (const dep of [...(depends.get(itemId) ?? [])].sort()) {
    if (depends.has(dep)) next = Math.max(next, 1 + depth(dep, depends, memo));
  }
  memo.set(itemId, next);
  return next;
}

function columnOf(itemId: string, items: readonly { itemId: string; dependsOn: readonly string[] }[]): number {
  return depth(itemId, new Map(items.map((item) => [item.itemId, item.dependsOn])), new Map());
}

/** 每项只留最后一次让它变成现在这样的主管修订。删掉后又回到方案里的，不再标删。 */
export function leadMarks(facts: readonly PlanFact[]): LeadMark[] {
  const revised = new Map(facts.filter((fact) => fact.type === 'plan.revised').map((fact) => [fact.revision, fact]));
  const marks = new Map<string, LeadMark>();
  const confirms = facts.filter((fact) => fact.type === 'plan.confirmed' && fact.by === 'lead').sort((a, b) => a.revision - b.revision);
  for (const confirm of confirms) {
    const rev = revised.get(confirm.revision);
    if (rev?.changes === undefined) continue;
    const before = facts.find((fact) => fact.revision === confirm.revision - 1 && fact.items !== undefined)?.items ?? [];
    const beforeById = new Map(before.map((item) => [item.itemId, item]));
    const after = rev.items ?? [];
    const reason = rev.reason === undefined ? {} : { reason: rev.reason };
    for (const change of rev.changes) {
      if (change.op === 'add') {
        marks.set(change.item.itemId, {
          itemId: change.item.itemId, title: change.item.title, kind: 'added', revision: confirm.revision, column: columnOf(change.item.itemId, after), ...reason,
        });
      } else if (change.op === 'remove') {
        const item = beforeById.get(change.itemId);
        marks.set(change.itemId, {
          itemId: change.itemId, title: item?.title ?? change.itemId, kind: 'removed', revision: confirm.revision, column: columnOf(change.itemId, before), ...reason,
        });
      } else {
        const fields = Object.keys(change.set).filter((key) => TOUCH.has(key)).sort();
        if (fields.length === 0) continue;
        const item = beforeById.get(change.itemId);
        marks.set(change.itemId, {
          itemId: change.itemId, title: item?.title ?? change.itemId, kind: 'changed', revision: confirm.revision, column: columnOf(change.itemId, after), ...reason,
        });
      }
    }
  }
  const latest = [...facts].reverse().find((fact) => fact.items !== undefined)?.items ?? [];
  const live = new Set(latest.map((item) => item.itemId));
  return [...marks.values()].filter((mark) => mark.kind !== 'removed' || !live.has(mark.itemId))
    .sort((a, b) => a.column - b.column || (a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0));
}
