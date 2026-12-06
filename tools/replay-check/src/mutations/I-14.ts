// I-14 的坏记录（11 第 6.2 节“停止后仍开始调用”）：好记录里要有一次停止（stop_requested 加同一批的 assignment.cancelled），
// 之后还有别的委派的模型调用和工具调用。把停止之后最后一次模型调用或工具调用挂到被停下的委派上；
// 另一种还把那条 assignment.cancelled 改到不存在的委派上，只剩 stop_requested 管着。at 是被挂过去的那次调用。
import type { EventEnvelope } from '@product/protocol';
import type { Mutation } from '../../mutate.js';
import { dataOf, edit, indexOf, where } from './edit.js';

const GONE = 'asg_7ZZZZZZZZZZZZZZZZZZZZZZZZZ';

/** 第一条 assignment.cancelled 取消的委派。 */
function stopped(good: readonly EventEnvelope[]): string {
  const cancelled = good[indexOf(good, where('assignment.cancelled'), '取消委派')];
  const assignmentId = cancelled === undefined ? undefined : dataOf(cancelled).assignmentId;
  if (typeof assignmentId !== 'string') throw new Error('好记录里取消委派的事件没有 assignmentId');
  return assignmentId;
}

/** 把最后一条 type 挂到 assignmentId 上；它必须在第一条取消之后。 */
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
