// I-07 的坏记录：同一任务第二条 initial 的干活委派；改派的 trigger 指向不相干的事件；上一个委派还没结束又派一个。
// 都从好记录里第一条不是 initial 的干活委派下手（好记录要有一次改派、重试或退回）。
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
