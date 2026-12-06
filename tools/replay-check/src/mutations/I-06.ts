// I-06 的坏记录（11 第 6.2 节“确认前开工”）：好记录要有一次在确认前改过的方案（第一次确认的那版比第 1 版多出一项），
// 和开工后又加了一项的修订。一种把第一次确认改成确认第 1 版，多出的那项就在包含它的确认之前开工了；
// 另一种把最后一次确认改到别的方案上，最后加的那项开工时没有包含它的确认。at 是那项的任务第一次开工。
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

/** 这一项的任务第一次开工的序号。 */
function firstStart(events: readonly EventEnvelope[], itemId: string | undefined): Seq {
  const task = events.find((e) => e.type === 'task.created' && itemId !== undefined && dataOf(e).planItemId === itemId);
  const ids = events.filter((e) => e.type === 'assignment.created' && task !== undefined && dataOf(e).taskId === dataOf(task).taskId).map((e) => dataOf(e).assignmentId);
  const start = events.find((e) => e.type === 'assignment.started' && ids.includes(dataOf(e).assignmentId));
  if (start === undefined) throw new Error(`好记录里方案项 ${itemId ?? '（无）'} 的任务没有开工`);
  return start.seq;
}

/** 第 nth 次确认的那一版比 base 那一版多出的第一项。 */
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
