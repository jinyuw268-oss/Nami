// I-01 的坏记录（11 第 6.3 节）：改一条 data（不重算，链在那条断开）；删中间一条；跳号。
// 后两种把指向被删或被改号那条的 cause 一并接上、重算后面的 hash，只留下序号不连续这一处。
import { middleOf, reseal, type Mutation } from '../../mutate.js';

export const mutations: readonly Mutation[] = [
  {
    name: '改一条 data',
    apply(good) {
      const i = middleOf(good);
      const events = [...good];
      const target = events[i];
      if (target === undefined) throw new Error('取不到中间那条');
      events[i] = { ...target, data: { tampered: true } };
      return { events, at: target.seq };
    },
  },
  {
    name: '删中间一条',
    apply(good) {
      const i = middleOf(good);
      const removed = good[i];
      const next = good[i + 1];
      if (removed === undefined || next === undefined) throw new Error('取不到中间那条');
      const events = good.filter((_, k) => k !== i).map((event) => (event.cause === removed.seq ? { ...event, cause: removed.cause ?? 1 } : event));
      return { events: reseal(events, i), at: next.seq };
    },
  },
  {
    name: '跳号',
    apply(good) {
      const i = middleOf(good);
      const from = good[i];
      if (from === undefined) throw new Error('取不到中间那条');
      const events = good.map((event, k) => {
        if (k < i) return event;
        const cause = event.cause !== undefined && event.cause >= from.seq ? event.cause + 1 : event.cause;
        return { ...event, seq: event.seq + 1, ...(cause === undefined ? {} : { cause }) };
      });
      return { events: reseal(events, i), at: from.seq + 1 };
    },
  },
];
