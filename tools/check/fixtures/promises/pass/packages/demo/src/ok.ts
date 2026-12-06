// 不应报的写法：await、return、void（写明原因）、赋值保存、交给 Promise.all、同步的 forEach
declare function load(): Promise<number>;
declare const flag: boolean;
declare const items: number[];
declare function sync(n: number): void;

export async function a(): Promise<number> {
  await load();
  void load(); // 日志落盘不影响结果，不等它
  const p = load();
  const q = flag ? load() : undefined;
  void q; // 只为不报“没用到”，q 里的 Promise 本来就不等
  const results = await Promise.all(items.map(async (n) => (await load()) + n));
  for (const n of items) {
    await load();
    sync(n);
  }
  items.forEach((n) => sync(n));
  items.forEach(sync);
  let pending: Promise<number> | undefined;
  pending = load();
  return (await p) + results.length + (pending === undefined ? 0 : 1);
}

export function b(): Promise<number> {
  return load();
}

export const c = (): Promise<number> => load();

// void 写明了原因：行末、上一行（行注释或块注释）、跨行的 void 在开头那一行；void 一个不是 Promise 的值不要求；
// node:test 的顶层调用不要求（它们本来就不用等）
export async function d(): Promise<number> {
  void load(); // 不等：日志落盘不影响结果
  // 不等：指标上报失败也不影响这一步
  void load();
  /* 不等：缓存预热 */
  void load();
  void load().then(
    () => 1, // 不等：这一条的原因写在第二行也算（同一个 void 表达式内）
    () => 2,
  );
  const n = 1;
  void n;
  return n;
}
