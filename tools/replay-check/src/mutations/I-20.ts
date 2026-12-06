// I-20 and the bad record of the United Nations (11 s. 6.3): from model.call_started And the good record goes.includes The instructions, the message, the results, the approval of the attachment) are only to destroy the "model input is retroactive".
// Instructions entered but not listed: call once includes.instructions There's no one in the call after this instruction. The approval is the same.
// Lists events not directed, pointing to events after this article, and returns the information and results that do not exist: includes Reido plus one, and nothing else.at It's the serial number of the call (or the first call after the instruction).
// A good record is to have a call that contains instructions, a list that approves the call of the attachment, a copy of the instruction that follows the call; and no one leaves.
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

/** First call to meet the condition (subscript); no, no, no.*/
function firstCall(good: readonly EventEnvelope[], what: string, ok: (event: EventEnvelope) => boolean = () => true): number {
  const index = callIndexes(good).find((i) => ok(at(good, i)));
  if (index === undefined) throw new Error(`好记录里没有能造“${what}”的调用`);
  return index;
}

/** The call for a given type of instruction is indicated: includes.instructions Order of Rey.type The events.*/
function listing(good: readonly EventEnvelope[], type: string): { call: number; seq: number } {
  for (const call of callIndexes(good)) {
    const seq = listOf(at(good, call), 'instructions').find((n) => good.some((event) => event.seq === n && event.type === type));
    if (typeof seq === 'number') return { call, seq };
  }
  throw new Error(`好记录里没有哪个调用的 includes.instructions 列了 ${type}`);
}

/** Take it off.listing The one with the one; at It was the first call since it was made.*/
function dropListed(good: readonly EventEnvelope[], type: string): { events: EventEnvelope[]; at: number } {
  const { call, seq } = listing(good, type);
  const next = callIndexes(good).find((i) => at(good, i).seq > seq);
  if (next === undefined) throw new Error(`第 ${seq} 条之后没有调用`);
  const kept = listOf(at(good, call), 'instructions').filter((n) => n !== seq);
  return { events: withList(good, call, 'instructions', kept), at: at(good, next).seq };
}

/** Call to the first call key Add a list.*/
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
