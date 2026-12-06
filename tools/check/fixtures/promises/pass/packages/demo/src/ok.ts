// The following shall not be reported: await, return, void (identify the reason) Save the value.Promise.all,Sync forEach
declare function load(): Promise<number>;
declare const flag: boolean;
declare const items: number[];
declare function sync(n: number): void;

export async function a(): Promise<number> {
  await load();
  void load(); // The logs don't affect the results.
  const p = load();
  const q = flag ? load() : undefined;
  void q; // I'm just not gonna say "no" to that.q- Yes.Promise It doesn't even exist.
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

// void Reason: At the end of the line, previous line (line or block comment), cross line void In the beginning line; void One is not.Promise (a) The value of the contract is not required;
// node:test The top level calls are not required.
export async function d(): Promise<number> {
  void load(); // Different: Logging does not affect the outcome
  // Different: Neither does the failure of reporting the indicator affect this step
  void load();
  /* Different: Cache preheating*/
  void load();
  void load().then(
    () => 1, // Different: The reason for this article is also given in the second line (same)void Within Expression)
    () => 2,
  );
  const n = 1;
  void n;
  return n;
}
