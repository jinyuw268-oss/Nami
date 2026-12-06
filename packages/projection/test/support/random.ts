// 性质测试用的确定的随机源（mulberry32）：同一个种子得到同一串值，失败时按种子重现。不用 Math.random（CR-08）。
// 写法同 packages/protocol/test/support/random.ts；testkit 依赖本包，本包的测试不能反过来引用它。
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
