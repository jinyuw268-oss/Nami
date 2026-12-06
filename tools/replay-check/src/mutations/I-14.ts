// I-14"The bad record" (11 Section 6.2 "Always call after stop"): a good record should be stopped once.stop_requested Add the same one.assignment.cancelled),
// There are other accredited models and tools to call... the last call to the model or tool after the stoppage is hung on the stoppage assignment;
// The other one still has that one.assignment.cancelled To an assignment that doesn't exist, only one.stop_requested- I don't care.at It was the call that got hung up.
import type { EventEnvelope } from '@product/protocol';
import type { Mutation } from '../../mutate.js';
import { dataOf, edit, indexOf, where } from './edit.js';

const GONE = 'asg_7ZZZZZZZZZZZZZZZZZZZZZZZZZ';

/** Article I assignment.cancelled Cancelled assignments.*/
function stopped(good: readonly EventEnvelope[]): string {
  const cancelled = good[indexOf(good, where('assignment.cancelled'), '取消委派')];
  const assignmentId = cancelled === undefined ? undefined : dataOf(cancelled).assignmentId;
  if (typeof assignmentId !== 'string') throw new Error('好记录里取消委派的事件没有 assignmentId');
  return assignmentId;
}

/** Put the last one on.type Hang on assignmentId On; it must be cancelled after the first.*/
function moveLast(events: readonly EventEnvelope[], type: string, assignmentId: string): { events: EventEnvelope[]; at: number } {
  const nth = events.filter(where(type)).length - 1;
  const { events: out, edited } = edit(events, where(type), `最后一条 ${type}`, (e) => ({ scope: { ...e.scope, assignmentId: assignmentId as `asg_${string}` } }), nth);
  const cancelledAt = events[indexOf(events, where('assignment.cancelled'), '取消委派')]?.seq ?? Infinity;
  if (edited <= cancelledAt) throw new Error(`好记录里 ${type} 都在第一次取消之前`);
  return { events: out, at: edited };
}

export const mutations: readonly Mutation[] = [
  { name: '取消之后又开始模型调用', apply: (good) => moveLast(good, 'model.call_started', stopped(good)) },
  { name: '取消之后又开始工具调用', apply: (good) => moveLast(good, 'tool.call_started', stopped(good)) },
  {
    name: '停止请求之后委派没取消，照样开始模型调用',
    apply(good) {
      const id = stopped(good);
      const { events } = edit(good, where('assignment.cancelled'), '取消委派', (e) => ({ data: { ...dataOf(e), assignmentId: GONE } }));
      return moveLast(events, 'model.call_started', id);
    },
  },
];
