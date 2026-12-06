// Established random source for nature testing (mulberry32) with generator: the same torrent gets the same string value and repeats it by torrent when it fails.Math.random (CR-08).
import type { JsonValue } from '../../src/index.js';

export interface Rng {
  next(): number;
  int(max: number): number;
  pick<T>(items: readonly T[]): T;
}

export function rng(seed: number): Rng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (max: number): number => Math.floor(next() * max);
  return {
    next,
    int,
    pick<T>(items: readonly T[]): T {
      const item = items[int(items.length)];
      if (item === undefined) throw new Error('pick 要非空、不含 undefined 的数组');
      return item;
    },
  };
}

const CHARS = ['a', 'Z', '0', ' ', '"', '\\', '\n', '\u0000', '中', '😀', '_', '.'];
const KEYS = ['a', 'b', 'kind', 'data', '名字', 'x y', '', '0'];

export function text(r: Rng, maxLength = 8): string {
  let out = '';
  for (let i = r.int(maxLength + 1); i > 0; i -= 1) out += r.pick(CHARS);
  return out;
}

// Any JSON Value: Does not contain -0 (JSON# Returning to #0, no__proto__Keys.
export function jsonValue(r: Rng, depth = 3): JsonValue {
  switch (r.int(depth > 0 ? 7 : 5)) {
    case 0: return null;
    case 1: return r.next() < 0.5;
    case 2: return r.next() < 0.5 ? r.int(2000) - 1000 : (r.next() - 0.5) * 1e6 + 0.25;
    case 3: return text(r);
    case 4: return r.int(10);
    case 5: return Array.from({ length: r.int(4) }, () => jsonValue(r, depth - 1));
    default: {
      const out: { [key: string]: JsonValue } = {};
      for (let i = r.int(4); i > 0; i -= 1) out[r.pick(KEYS)] = jsonValue(r, depth - 1);
      return out;
    }
  }
}

class Thing {
  readonly label = 'thing';
}

// Any value: JSON Add value to value undefined, NaN Infinite, bigint, symbol function, function, Map, class examples, empty arrays.
export function anyValue(r: Rng): unknown {
  const odd: readonly (() => unknown)[] = [
    () => undefined, () => Number.NaN, () => Number.POSITIVE_INFINITY, () => 10n, () => Symbol('s'),
    () => (): number => 1, () => new Map([['a', 1]]), () => new Thing(), () => [1, , 3], () => ({ nested: { deep: undefined } }),
  ];
  return r.next() < 0.6 ? jsonValue(r) : r.pick(odd)();
}
