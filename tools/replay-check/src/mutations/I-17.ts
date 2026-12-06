// I-17 bad record (11 § 6.3): Put known false keys (testkit It's...fakeSecret ( ) Export in secrets,test and verify It's...secrets Use the same one to put it in the record and only to break the key.
// 1 The whole text of the message; 2 to be split between two segments of the same component and the output of the model; 3 to be split between two sections of the same road and the output of the tool.
// 23, all change the characters in the clip, not the length, so...offset, textLength Right as always (in the past)I-22- Yeah.
// Two other methods of construction in row 11 tool.call_finished.result, hidden in the request for model services)I-17 The test is directly based on the data catalogue.
// There's one in the good record.message.sent, a model output of at least two characters each for the same widget, a tool output of at least two characters each for the same widget; no drop.
import { isPlainObject, type EventEnvelope } from '@product/protocol';
import { fakeSecret } from '@product/testkit';
import { reseal, type Mutation } from '../../mutate.js';

export const secrets: readonly string[] = [fakeSecret('model-key')];

function secret(): string {
  const first = secrets[0];
  if (first === undefined) throw new Error('没有假密钥');
  return first;
}

function at(good: readonly EventEnvelope[], index: number): EventEnvelope {
  const event = good[index];
  if (event === undefined) throw new Error(`取不到第 ${index + 1} 条`);
  return event;
}

function dataOf(event: EventEnvelope): Record<string, unknown> {
  if (!isPlainObject(event.data)) throw new Error(`第 ${event.seq} 条的数据不是对象`);
  return event.data;
}

function replaceData(good: readonly EventEnvelope[], edits: ReadonlyMap<number, Record<string, unknown>>): EventEnvelope[] {
  const events = good.map((event, index) => {
    const data = edits.get(index);
    return data === undefined ? event : { ...event, data };
  });
  return reseal(events, Math.min(...edits.keys()));
}

/** Two adjacent sections of the way: the same key Streams (%2)model.output_delta By call and widget, tool.output_delta- What do you call?*/
interface Piece { index: number; text: string }

function textOf(event: EventEnvelope): string | undefined {
  const data = dataOf(event);
  if (event.type === 'tool.output_delta') return typeof data['text'] === 'string' ? data['text'] : undefined;
  const text = data['text'];
  return isPlainObject(text) && typeof text['modelText'] === 'string' ? text['modelText'] : undefined;
}

function keyOf(event: EventEnvelope): string {
  const data = dataOf(event);
  return event.type === 'tool.output_delta' ? `${String(data['toolCallId'])}:${String(data['stream'])}` : `${String(data['callId'])}:${String(data['part'])}`;
}

function adjacentPair(good: readonly EventEnvelope[], type: string, need: number): [Piece, Piece] {
  const last = new Map<string, Piece>();
  for (const [index, event] of good.entries()) {
    if (event.type !== type) continue;
    const text = textOf(event);
    if (text === undefined) continue;
    const key = keyOf(event);
    const before = last.get(key);
    if (before !== undefined && before.text.length >= need && text.length >= need) return [before, { index, text }];
    last.set(key, { index, text });
  }
  throw new Error(`好记录里没有同一路相邻的两段 ${type}（各至少 ${need} 个字符）`);
}

/** The first half of the first paragraph is replaced by the first half of the key, the second half is replaced by the second half; the length is the same.*/
function splitAcross(good: readonly EventEnvelope[], type: string): { events: EventEnvelope[]; at: number } {
  const key = secret();
  const half = Math.floor(key.length / 2);
  const [a, b] = adjacentPair(good, type, key.length - half);
  const withText = (event: EventEnvelope, text: string): Record<string, unknown> => {
    const data = dataOf(event);
    const old = data['text'];
    return type === 'tool.output_delta' ? { ...data, text } : { ...data, text: { ...(isPlainObject(old) ? old : {}), modelText: text } };
  };
  const first = a.text.slice(0, a.text.length - half) + key.slice(0, half);
  const second = key.slice(half) + b.text.slice(key.length - half);
  const edits = new Map([[a.index, withText(at(good, a.index), first)], [b.index, withText(at(good, b.index), second)]]);
  return { events: replaceData(good, edits), at: at(good, b.index).seq };
}

export const mutations: readonly Mutation[] = [
  {
    name: '假密钥整个写进一条消息的正文',
    apply(good) {
      const index = good.findIndex((event) => event.type === 'message.sent' && typeof dataOf(event)['body'] === 'string');
      if (index < 0) throw new Error('好记录里没有 message.sent');
      const event = at(good, index);
      return { events: replaceData(good, new Map([[index, { ...dataOf(event), body: `${String(dataOf(event)['body'])} ${secret()}` }]])), at: event.seq };
    },
  },
  { name: '假密钥拆在两段模型输出之间', apply: (good) => splitAcross(good, 'model.output_delta') },
  { name: '假密钥拆在两段工具输出之间', apply: (good) => splitAcross(good, 'tool.output_delta') },
];
