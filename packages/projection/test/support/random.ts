// Established random source for nature testing (mulberry32: The same torrent gets the same string value and repeats it by torrent when it fails. Not needed Math.random (CR-08).
// Same as in the same.packages/protocol/test/support/random.ts; testkit With this package, the package's test cannot be re-referenced.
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
