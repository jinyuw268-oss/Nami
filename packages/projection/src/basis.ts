// Basis check when developing and testing (01 Section 7.4, last article, no variables I-04: The value of the calculator changes every event it handles Tracked Fields, the basis must be this event.
// Only compare Tracked The value, not the value; the unchanged subtree is the same reference, skipping directly.
import { childPath, isPlainObject, type Seq } from '@product/protocol';
import { isTracked } from './tracked.js';

/** In the first two states, new or changed values, and there's no one else in the base.seq The strip.Tracked Path to field; no empty array.*/
export function basisViolations(before: unknown, after: unknown, seq: Seq): string[] {
  const found: string[] = [];
  walk(before, after, seq, '', found);
  return found;
}

function walk(before: unknown, after: unknown, seq: Seq, at: string, found: string[]): void {
  if (before === after) return;
  if (isTracked(after)) {
    const changed = !isTracked(before) || !sameValue(before.value, after.value);
    if (changed && !after.basis.includes(seq)) found.push(at);
    return;
  }
  if (Array.isArray(after)) {
    const items: readonly unknown[] = after;
    const previous: readonly unknown[] = Array.isArray(before) ? before : [];
    items.forEach((item, i) => walk(previous[i], item, seq, childPath(at, i), found));
    return;
  }
  if (!isPlainObject(after)) return;
  const previous = isPlainObject(before) ? before : {};
  for (const key of Object.keys(after).sort()) walk(previous[key], after[key], seq, childPath(at, key), found);
}

/** Structure equal: normal objects (same collection of keys, unrelated to order), arrays (in order), original values; NaN Equal NaN. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b || (Number.isNaN(a) && Number.isNaN(b))) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    const left: readonly unknown[] = a;
    const right: readonly unknown[] = b;
    return left.length === right.length && left.every((item, i) => sameValue(item, right[i]));
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const keys = Object.keys(a).sort();
  const others = Object.keys(b).sort();
  return keys.length === others.length && keys.every((key, i) => key === others[i] && sameValue(a[key], b[key]));
}

/** Freeze every layer of the normal object and array, and then reverse the rule as soon as the last state is changed. The frozen one does not go in: the frozen tree is frozen.*/
export function deepFreeze<T>(value: T): T {
  if (Object.isFrozen(value)) return value;
  if (isPlainObject(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value).sort()) deepFreeze(value[key]);
  } else if (Array.isArray(value)) {
    Object.freeze(value);
    const items: readonly unknown[] = value;
    for (const item of items) deepFreeze(item);
  }
  return value;
}
