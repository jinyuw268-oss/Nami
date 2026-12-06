// CR-09: Order by key in front of the object.
export function keysOf(state: Record<string, number>): string[] {
  const out: string[] = [];
  for (const key in state) out.push(key); // expect: CR-09
  return out;
}
export const mapped = (s: Record<string, number>): string[] => Object.keys(s).map((k) => k); // expect: CR-09
export const values = (s: Record<string, number>): number[] => Object.values(s); // expect: CR-09
export const kept = (s: Record<string, number>): [string, number][] => Object.entries(s).filter(([, v]) => v > 0); // expect: CR-09
export const own = (s: object): (string | symbol)[] => Reflect.ownKeys(s); // expect: CR-09
export const first = (s: object): string | undefined => Object.getOwnPropertyNames(s)[0]; // expect: CR-09
export const lister = Object.keys; // expect: CR-09
