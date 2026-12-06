// I-05, I-07 to I-11 The change is shared: replace it with a good record, and recalculate it from that one; and if you don't find a good record, you'll miss it.
import type { EventEnvelope, JsonValue, Seq } from '@product/protocol';
import { isPlainObject } from '@product/protocol';
import { reseal } from '../../mutate.js';

export type Match = (event: EventEnvelope) => boolean;

/** Type type In the data.key Equal value That kind of thing.*/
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

/** Change the last one.nth (a) a match of events; data The median value is undefined The key is deleted.*/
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

/** Event data is taken by object; it is either object or empty object.*/
export function dataOf(event: EventEnvelope): Record<string, JsonValue> {
  return isPlainObject(event.data) ? (event.data as Record<string, JsonValue>) : {};
}
