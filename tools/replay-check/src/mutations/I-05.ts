// I-05"The bad record: the child mission task.completed It's not by assignment.completed Caused; root not by deliver (a) Caused; task.completed The source is not observed.
import type { Mutation } from '../../mutate.js';
import { dataOf, edit, seqOf, where, type Match } from './edit.js';

const subtaskDone: Match = where('task.completed');

export const mutations: readonly Mutation[] = [
  {
    name: '子任务的完成指向开工，不是委派完成',
    apply(good) {
      const done = good.find(subtaskDone);
      const assignmentId = done === undefined ? undefined : dataOf(done).assignmentId;
      const started = seqOf(good, where('assignment.started', 'assignmentId', assignmentId ?? null), '委派开工');
      const { events, edited } = edit(good, subtaskDone, '子任务完成', () => ({ cause: started }));
      return { events, at: edited };
    },
  },
  {
    name: '根任务的完成指向别的任务完成，不是 deliver',
    apply(good) {
      const other = seqOf(good, where('task.completed'), '子任务完成');
      const { events, edited } = edit(good, where('task.completed'), '根任务完成', () => ({ cause: other }), 1);
      return { events, at: edited };
    },
  },
  {
    name: '完成的来源性质不是 observed',
    apply(good) {
      const { events, edited } = edit(good, where('task.completed'), '任务完成', () => ({ provenance: 'model' }));
      return { events, at: edited };
    },
  },
];
