// I-06 The bad record (11 section 6.2 "Pre-Recognition work"): a good record has a programme that was modified before confirmation (one more version than version 1 was first confirmed), and the first version of the book is a good one.
// (b) A revision was added after the start of work. One of the changes was to confirm first confirmation to version 1, and the additional item was started before it was included;
// The other one, which was to change the last confirmation to another, was not included in the last one.at It was the first time that the mission started.
import type { EventEnvelope, JsonValue, Seq } from '@product/protocol';
import { isPlainObject } from '@product/protocol';
import type { Mutation } from '../../mutate.js';
import { dataOf, edit, where } from './edit.js';

const OTHER_PLAN = 'pln_7ZZZZZZZZZZZZZZZZZZZZZZZZZ';

function itemsOf(events: readonly EventEnvelope[], planId: JsonValue | undefined, revision: JsonValue | undefined): string[] {
  const source = events.find((e) => (e.type === 'plan.proposed' || e.type === 'plan.revised') && dataOf(e).planId === planId && dataOf(e).revision === revision);
  const items = source === undefined ? undefined : dataOf(source).items;
  return Array.isArray(items) ? items.flatMap((item) => (isPlainObject(item) && typeof item['itemId'] === 'string' ? [item['itemId']] : [])) : [];
}

/** The first time this mission started.*/
function firstStart(events: readonly EventEnvelope[], itemId: string | undefined): Seq {
  const task = events.find((e) => e.type === 'task.created' && itemId !== undefined && dataOf(e).planItemId === itemId);
  const ids = events.filter((e) => e.type === 'assignment.created' && task !== undefined && dataOf(e).taskId === dataOf(task).taskId).map((e) => dataOf(e).assignmentId);
  const start = events.find((e) => e.type === 'assignment.started' && ids.includes(dataOf(e).assignmentId));
  if (start === undefined) throw new Error(`好记录里方案项 ${itemId ?? '（无）'} 的任务没有开工`);
  return start.seq;
}

/** I'm sorry.nth The edition that was confirmed base The first one that's over.*/
function added(events: readonly EventEnvelope[], nth: number, base: (confirms: readonly EventEnvelope[]) => JsonValue | undefined): string | undefined {
  const confirms = events.filter(where('plan.confirmed'));
  const confirm = confirms[nth];
  if (confirm === undefined) return undefined;
  const { planId, revision } = dataOf(confirm);
  const before = new Set(itemsOf(events, planId, base(confirms)));
  return itemsOf(events, planId, revision).find((id) => !before.has(id));
}

export const mutations: readonly Mutation[] = [
  {
    name: '第一次确认的改成第 1 版，第 2 版加的项先开工',
    apply(good) {
      const at = firstStart(good, added(good, 0, () => 1));
      const { events } = edit(good, where('plan.confirmed'), '方案确认', (e) => ({ data: { ...dataOf(e), revision: 1 } }));
      return { events, at };
    },
  },
  {
    name: '开工后加项的那次确认没写出来',
    apply(good) {
      const last = good.filter(where('plan.confirmed')).length - 1;
      const previous = (confirms: readonly EventEnvelope[]): JsonValue | undefined => {
        const prior = confirms[last - 1];
        return prior === undefined ? undefined : dataOf(prior).revision;
      };
      const at = firstStart(good, added(good, last, previous));
      const { events } = edit(good, where('plan.confirmed'), '方案确认', (e) => ({ data: { ...dataOf(e), planId: OTHER_PLAN } }), last);
      return { events, at };
    },
  },
];
