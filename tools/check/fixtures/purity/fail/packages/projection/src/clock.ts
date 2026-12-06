// E-11: Read the clock, count random, do it I/O All the writings, one in every row.
export function now(): number {
  return Date.now(); // expect: E-11
}
export const started = new Date(0); // expect: E-11
export const tick = performance.now(); // expect: E-11
export function later(run: () => void): void {
  setTimeout(run, 10); // expect: E-11
  queueMicrotask(run); // expect: E-11
}
export async function load(): Promise<unknown> {
  return fetch('https://example.com/x'); // expect: E-11
}
export const pid = process.pid; // expect: E-11
export const viaGlobal = globalThis.Date; // expect: E-11
export const viaSelf = self.crypto; // expect: E-11
export const uuid = crypto.randomUUID(); // expect: E-11
export function log(text: string): void {
  console.log(text); // expect: E-11
}
export const dice = Math.random(); // expect: E-11
export const dice2 = Math['random'](); // expect: E-11
export const { random } = Math; // expect: E-11
export const holder = { clock: Date }; // expect: E-11
export const floor = Math.floor(1.5);
