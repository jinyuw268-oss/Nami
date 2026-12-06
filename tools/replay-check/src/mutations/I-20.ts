// I-20 的坏记录（11 第 6.3 节）：从含 model.call_started 的好记录出发（调用的 includes 列了指示、消息、结果回传、审批附言），只破坏“模型输入可追溯”这一条。
// 指示进了请求却没列：把一次调用 includes.instructions 里的某条拿掉，这条指示之后的调用里再没有谁列它；审批附言同理。
// 列了不是指示的事件、指向本条之后的事件、不存在的消息和结果回传：往 includes 里多加一项，别的都不动。at 是该次调用（或指示之后的第一次调用）的序号。
// 好记录里要有一个列了指示的调用、一个列了审批附言的调用、一条本调用之后的指示；没有就抛。
import { isPlainObject, type EventEnvelope } from '@product/protocol';
import { reseal, type Mutation } from '../../mutate.js';

type Key = 'instructions' | 'messages' | 'reports';

function at(good: readonly EventEnvelope[], index: number): EventEnvelope {
  const event = good[index];
  if (event === undefined) throw new Error(`取不到第 ${index + 1} 条`);
  return event;
}

function includesOf(event: EventEnvelope): { input: Record<string, unknown>; includes: Record<string, unknown> } {
  const input = isPlainObject(event.data) ? event.data['input'] : undefined;
  const includes = isPlainObject(input) ? input['includes'] : undefined;
  if (!isPlainObject(input) || !isPlainObject(includes)) throw new Error(`第 ${event.seq} 条没有 input.includes`);
  return { input, includes };
}

function listOf(event: EventEnvelope, key: Key): unknown[] {
  const list = includesOf(event).includes[key];
  return Array.isArray(list) ? list : [];
}

function withList(good: readonly EventEnvelope[], index: number, key: Key, list: unknown[]): EventEnvelope[] {
  const event = at(good, index);
  if (!isPlainObject(event.data)) throw new Error(`第 ${event.seq} 条的数据不是对象`);
  const { input, includes } = includesOf(event);
  const events = [...good];
  events[index] = { ...event, data: { ...event.data, input: { ...input, includes: { ...includes, [key]: list } } } };
  return reseal(events, index);
}

const callIndexes = (good: readonly EventEnvelope[]): number[] => good.flatMap((event, index) => (event.type === 'model.call_started' ? [index] : []));

/** 第一个满足条件的调用（下标）；没有就抛。 */
function firstCall(good: readonly EventEnvelope[], what: string, ok: (event: EventEnvelope) => boolean = () => true): number {
  const index = callIndexes(good).find((i) => ok(at(good, i)));
  if (index === undefined) throw new Error(`好记录里没有能造“${what}”的调用`);
  return index;
}

/** 列了某一类指示的调用：includes.instructions 里有序号指向 type 的事件。 */
function listing(good: readonly EventEnvelope[], type: string): { call: number; seq: number } {
  for (const call of callIndexes(good)) {
    const seq = listOf(at(good, call), 'instructions').find((n) => good.some((event) => event.seq === n && event.type === type));
    if (typeof seq === 'number') return { call, seq };
  }
  throw new Error(`好记录里没有哪个调用的 includes.instructions 列了 ${type}`);
}

/** 拿掉 listing 的那一条；at 是它之后的第一次调用（指示到了以后，这个委派的调用里再没有谁列它）。 */
function dropListed(good: readonly EventEnvelope[], type: string): { events: EventEnvelope[]; at: number } {
  const { call, seq } = listing(good, type);
  const next = callIndexes(good).find((i) => at(good, i).seq > seq);
  if (next === undefined) throw new Error(`第 ${seq} 条之后没有调用`);
  const kept = listOf(at(good, call), 'instructions').filter((n) => n !== seq);
  return { events: withList(good, call, 'instructions', kept), at: at(good, next).seq };
}

/** 往第一个调用的 key 列表里加一项。 */
function addToFirstCall(good: readonly EventEnvelope[], key: Key, extra: (call: EventEnvelope) => unknown, what: string): { events: EventEnvelope[]; at: number } {
  const index = firstCall(good, what);
  const call = at(good, index);
  return { events: withList(good, index, key, [...listOf(call, key), extra(call)]), at: call.seq };
}

export const mutations: readonly Mutation[] = [
  {
    name: '指示进了请求却没列：拿掉 includes.instructions 里的一条指示',
    apply: (good) => dropListed(good, 'intervention.instruction_added'),
  },
  {
    name: '审批附言没列：拿掉 includes.instructions 里的 approval.resolved',
    apply: (good) => dropListed(good, 'approval.resolved'),
  },
  {
    name: '列了不是指示的事件：includes.instructions 里多一项指向消息或结果回传',
    apply: (good) => addToFirstCall(good, 'instructions', (call) => {
      const other = good.find((event) => event.seq < call.seq && event.type !== 'intervention.instruction_added' && event.type !== 'approval.resolved');
      if (other === undefined) throw new Error('调用之前没有别的事件');
      return other.seq;
    }, '列了不是指示的事件'),
  },
  {
    name: '指示序号在本条之后：includes.instructions 里多一项指向后面的指示',
    apply: (good) => addToFirstCall(good, 'instructions', (call) => {
      const later = good.find((event) => event.seq > call.seq && event.type === 'intervention.instruction_added');
      if (later === undefined) throw new Error('调用之后没有指示');
      return later.seq;
    }, '指示序号在本条之后'),
  },
  {
    name: '列了不存在的消息',
    apply: (good) => addToFirstCall(good, 'messages', () => 'msg_00000000000000000000000999', '列了不存在的消息'),
  },
  {
    name: '列了不存在的结果回传',
    apply: (good) => addToFirstCall(good, 'reports', () => 'asg_00000000000000000000000999', '列了不存在的结果回传'),
  },
];
