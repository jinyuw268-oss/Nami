// Small pieces of the rule of extrapolation: state of the world recognize Only the type in the core directory is released. The rules are then pressed.type Zoom In data.
import type { CoreEvent, EventEnvelope } from '@product/protocol';

export function asCore(event: EventEnvelope): CoreEvent {
  return event as CoreEvent;
}

/** Key-ordered entries: The extrapolation cannot change with the insertion order (01 Section 7.5 Article 2).*/
export function sortedValues<T>(record: Record<string, T>): T[] {
  return Object.keys(record).sort().flatMap((key) => {
    const value = record[key];
    return value === undefined ? [] : [value];
  });
}

export function omit<T>(record: Record<string, T>, drop: string): Record<string, T> {
  const next: Record<string, T> = {};
  for (const key of Object.keys(record).sort()) {
    const value = record[key];
    if (key !== drop && value !== undefined) next[key] = value;
  }
  return next;
}

/** Resize: return to the object as it is (in the end)Projector The agreement: not to return to the same reference).*/
export function patch<T extends object>(record: Record<string, T>, key: string, next: NoInfer<T> | undefined): Record<string, T> {
  if (next === undefined || record[key] === next) return record;
  return { ...record, [key]: next };
}
