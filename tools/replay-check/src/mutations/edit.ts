// I-05、I-07 至 I-11 的变异共用：在好记录里按条件找一条改掉，从那条起重算哈希；找不到就是好记录里缺这种事件，抛错。
import type { EventEnvelope, JsonValue, Seq } from '@product/protocol';
import { isPlainObject } from '@product/protocol';
import { reseal } from '../../mutate.js';

export type Match = (event: EventEnvelope) => boolean;

/** 类型是 type、数据里 key 等于 value 的那种事件。 */
export function where(type: string, key?: string, value?: JsonValue): Match {
  return (event) => event.type === type && (key === undefined || (isPlainObject(event.data) && event.data[key] === value));
}

export function indexOf(events: readonly EventEnvelope[], match: Match, what: string, nth = 0): number {
  let found = -1;
  for (let i = 0, seen = 0; i < events.length; i += 1) {
    const event = events[i];
    if (event !== undefined && match(event) && seen++ === nth) {
      found = i;
      break;
    }
  }
  if (found < 0) throw new Error(`好记录里没有能造“${what}”的事件`);
  return found;
}

export function seqOf(events: readonly EventEnvelope[], match: Match, what: string, nth = 0): Seq {
  return events[indexOf(events, match, what, nth)]?.seq ?? 0;
}

/** 改第 nth 条匹配的事件；data 里值为 undefined 的键删掉。 */
export function edit(
  good: readonly EventEnvelope[], match: Match, what: string,
  change: (event: EventEnvelope) => Partial<EventEnvelope> & { data?: Record<string, JsonValue | undefined> }, nth = 0,
): { events: EventEnvelope[]; edited: Seq } {
  const i = indexOf(good, match, what, nth);
  const event = good[i];
  if (event === undefined) throw new Error('取不到事件');
  const { data, ...rest } = change(event);
  const next: EventEnvelope = { ...event, ...rest };
  if (data !== undefined) {
    const clean: Record<string, JsonValue> = {};
    for (const [key, value] of Object.entries(data)) if (value !== undefined) clean[key] = value;
    next.data = clean;
  }
  const events = [...good];
  events[i] = next;
  return { events: reseal(events, i), edited: event.seq };
}

/** 事件数据当对象取；不是对象就是空对象。 */
export function dataOf(event: EventEnvelope): Record<string, JsonValue> {
  return isPlainObject(event.data) ? (event.data as Record<string, JsonValue>) : {};
}
