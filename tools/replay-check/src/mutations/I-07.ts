// I-07"and the second part of the same mission initial Job assignment; reassignment trigger Pointing at unrelated events; the last assignment is not over yet, and another one is.
// Not the first one from the good record.initial I'm gonna have to re-assign, retest or return.
import type { Mutation } from '../../mutate.js';
import { dataOf, edit, type Match } from './edit.js';

const followUp: Match = (e) => e.type === 'assignment.created' && dataOf(e).purpose === 'work' && dataOf(e).reason !== 'initial';

export const mutations: readonly Mutation[] = [
  {
    name: '同一任务第二条 initial',
    apply(good) {
      const { events, edited } = edit(good, followUp, '后续委派', (e) => ({ data: { ...dataOf(e), reason: 'initial', trigger: undefined, inheritsFrom: undefined } }));
      return { events, at: edited };
    },
  },
  {
    name: 'trigger 指向不相干的事件',
    apply(good) {
      const { events, edited } = edit(good, followUp, '后续委派', (e) => ({ data: { ...dataOf(e), trigger: good[0]?.seq ?? 1 } }));
      return { events, at: edited };
    },
  },
  {
    name: '上一个委派没结束又派',
    apply(good) {
      const next = good.find(followUp);
      const previous = next === undefined ? undefined : dataOf(next).inheritsFrom;
      const ended: Match = (e) => ['assignment.completed', 'assignment.failed', 'assignment.cancelled'].includes(e.type) && dataOf(e).assignmentId === previous;
      const { events } = edit(good, ended, '上一任结束', (e) => ({ data: { ...dataOf(e), assignmentId: 'asg_7ZZZZZZZZZZZZZZZZZZZZZZZZZ' } }));
      return { events, at: next?.seq ?? 0 };
    },
  },
];
