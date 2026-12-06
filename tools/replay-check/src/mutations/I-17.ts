// I-17 的坏记录（11 第 6.3 节）：把已知的假密钥（testkit 的 fakeSecret()，导出在 secrets，测试和 verify 的 --secrets 用同一份）写进好记录，只破坏“密钥不进记录”这一条。
// ① 整个写进一条消息的正文；② 拆在同一部件相邻两段模型输出之间；③ 拆在同一路相邻两段工具输出之间。
// ②③ 都只换片段里的字符、不改长度，所以 offset、textLength 照样对得上（I-22 照样过）。
// 11 列的另两种造法（写进 tool.call_finished.result、藏进发往模型服务的请求体）改的是大块内容和夹具服务器的记录，不在事件里：由 I-17 的测试直接造数据目录核。
// 好记录里要有一条 message.sent、同一部件至少两段各 ≥ 20 个字符的模型输出、同一路至少两段各 ≥ 20 个字符的工具输出；没有就抛。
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

/** 一路输出里相邻的两段：同一个 key 的流（model.output_delta 按调用和部件，tool.output_delta 按工具调用和哪一路）。 */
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

/** 前一段结尾换成密钥的前半，后一段开头换成后半；长度不变。 */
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
