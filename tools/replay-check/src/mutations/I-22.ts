// I-22..of the record (11 section 6.3): Call from a complete model (call_started Snippets, call_finished The good record goes, only the "snipes together and answer in full".
// Drop a paragraph, repeat a paragraph to change the serial number: delete or insert a paragraph after seq and cause The whole flat, the records are still serial numbers, the Hash chain is intact, cause Point to the front (in %1)I-01, I-03- Yeah.
// There's at least two clips in the good record.text Parts (see figure)tools/test/replay-check/model-calls.ts I can't do it without it.
import { isPlainObject, type EventEnvelope } from '@product/protocol';
import { reseal, type Mutation } from '../../mutate.js';

function dataOf(event: EventEnvelope): Record<string, unknown> {
  if (!isPlainObject(event.data)) throw new Error(`第 ${event.seq} 条的数据不是对象`);
  return event.data;
}

interface Delta { index: number; callId: unknown; part: unknown; channel: unknown; offset: number }

function deltas(good: readonly EventEnvelope[]): Delta[] {
  const out: Delta[] = [];
  good.forEach((event, index) => {
    if (event.type !== 'model.output_delta') return;
    const data = dataOf(event);
    out.push({ index, callId: data['callId'], part: data['part'], channel: data['channel'], offset: typeof data['offset'] === 'number' ? data['offset'] : -1 });
  });
  return out;
}

const samePart = (a: Delta, b: Delta): boolean => a.callId === b.callId && a.part === b.part;

function pickDelta(good: readonly EventEnvelope[], ok: (delta: Delta, all: readonly Delta[]) => boolean, what: string): Delta {
  const all = deltas(good);
  const found = all.find((delta) => ok(delta, all));
  if (found === undefined) throw new Error(`好记录里没有能造“${what}”的片段`);
  return found;
}

const hasLater = (delta: Delta, all: readonly Delta[]): boolean => all.some((other) => other.index > delta.index && samePart(other, delta));
const isLastOfPart = (delta: Delta, all: readonly Delta[]): boolean => !hasLater(delta, all);

function eventAt(good: readonly EventEnvelope[], index: number): EventEnvelope {
  const event = good[index];
  if (event === undefined) throw new Error(`取不到第 ${index + 1} 条`);
  return event;
}

function replaceData(good: readonly EventEnvelope[], index: number, data: Record<string, unknown>): EventEnvelope[] {
  return reseal(good.map((event, i) => (i === index ? { ...event, data } : event)), index);
}

/** To put the event seq and cause Press both shift Diverse.*/
function shifted(event: EventEnvelope, shift: (seq: number) => number): EventEnvelope {
  const { cause, ...rest } = event;
  return { ...rest, seq: shift(event.seq), ...(cause === undefined ? {} : { cause: shift(cause) }) };
}

/** Delete subscript removed That one. Back there.seq Less one, cause Follow the squared.*/
function removeAt(good: readonly EventEnvelope[], removed: number): EventEnvelope[] {
  const gone = eventAt(good, removed).seq;
  const shift = (seq: number): number => (seq < gone ? seq : seq - 1);
  return reseal(good.filter((_, index) => index !== removed).map((event) => shifted(event, shift)), removed);
}

/** Underscript source One copy of that one, back of it.seq One.cause Move along; copy cause It's the original.*/
function duplicateAfter(good: readonly EventEnvelope[], source: number): EventEnvelope[] {
  const original = eventAt(good, source);
  const shift = (seq: number): number => (seq <= original.seq ? seq : seq + 1);
  const copy: EventEnvelope = { ...original, seq: original.seq + 1, id: `evt_${String(900000 + original.seq).padStart(26, '0')}`, cause: original.seq };
  const events = [
    ...good.slice(0, source + 1),
    copy,
    ...good.slice(source + 1).map((event) => shifted(event, shift)),
  ];
  return reseal(events, source + 1);
}

function finishedAfter(good: readonly EventEnvelope[], delta: Delta): number {
  const index = good.findIndex((event, i) => i > delta.index && event.type === 'model.call_finished' && dataOf(event)['callId'] === delta.callId);
  if (index < 0) throw new Error('这次调用没有 call_finished');
  return index;
}

export const mutations: readonly Mutation[] = [
  {
    name: '丢一段片段：同一部件中间少了一段，下一段的偏移对不上',
    apply(good) {
      const target = pickDelta(good, (delta, all) => hasLater(delta, all), '丢一段片段');
      const next = deltas(good).find((other) => other.index > target.index && samePart(other, target));
      if (next === undefined) throw new Error('取不到下一段');
      return { events: removeAt(good, target.index), at: eventAt(good, next.index).seq - 1 };
    },
  },
  {
    name: '重复一段片段：拷贝紧跟在原件后面，偏移回退',
    apply(good) {
      const target = pickDelta(good, () => true, '重复一段片段');
      return { events: duplicateAfter(good, target.index), at: eventAt(good, target.index).seq + 1 };
    },
  },
  {
    name: '偏移错位：某一段的 offset 与此前已收到的字符数对不上',
    apply(good) {
      const target = pickDelta(good, (delta) => delta.offset > 0, '偏移错位');
      return { events: replaceData(good, target.index, { ...dataOf(eventAt(good, target.index)), offset: target.offset + 1 }), at: eventAt(good, target.index).seq };
    },
  },
  {
    name: '最后一段被截短：text 部件的合计字符数少于 call_finished.textLength',
    apply(good) {
      const target = pickDelta(good, (delta, all) => delta.channel === 'text' && isLastOfPart(delta, all) && all.filter((d) => samePart(d, delta)).length > 1, '最后一段被截短');
      const data = dataOf(eventAt(good, target.index));
      const text = data['text'];
      if (!isPlainObject(text) || typeof text['modelText'] !== 'string' || text['modelText'].length < 2) throw new Error('取不到能截短的片段文字');
      const shorter = { ...data, text: { ...text, modelText: text['modelText'].slice(0, -1) } };
      return { events: replaceData(good, target.index, shorter), at: eventAt(good, finishedAfter(good, target)).seq };
    },
  },
  {
    name: 'call_finished.textLength 与片段合计不符',
    apply(good) {
      const target = pickDelta(good, (delta) => delta.channel === 'text', 'textLength 不符');
      const index = finishedAfter(good, target);
      const data = dataOf(eventAt(good, index));
      const length = data['textLength'];
      if (typeof length !== 'number') throw new Error('call_finished 没有 textLength');
      return { events: replaceData(good, index, { ...data, textLength: length + 1 }), at: eventAt(good, index).seq };
    },
  },
];
