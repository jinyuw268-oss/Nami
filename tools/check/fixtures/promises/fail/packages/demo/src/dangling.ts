// Suspended fare call: Type Promise But it's not.await, return, void
declare function load(): Promise<number>;
declare function maybe(): Promise<void> | undefined;
declare const flag: boolean;
declare const items: number[];

async function handler(n: number): Promise<void> {
  await load();
  void n;
}

export async function a(): Promise<void> {
  load(); // expect: CR-07
  load().then(() => 1); // expect: CR-07
  flag && load(); // expect: CR-07
  flag ? load() : undefined; // expect: CR-07
  new Promise<void>((resolve) => resolve()); // expect: CR-07
  maybe(); // expect: CR-07
  Promise.all([load()]); // expect: CR-07
  (load()); // expect: CR-07
  items.forEach(async (n) => { await load(); void n; }); // expect: CR-07
  items.forEach(handler); // expect: CR-07
  await load();
}
