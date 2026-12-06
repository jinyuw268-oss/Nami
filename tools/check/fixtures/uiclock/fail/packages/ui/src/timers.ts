// Outside the video clock directory: each mark.expect All the lines are reported; no one is reported.
export function direct(): void {
  setTimeout(() => undefined, 10); // expect: CR-24
  setInterval(() => undefined, 10); // expect: CR-24
  requestAnimationFrame(() => undefined); // expect: CR-24
  requestIdleCallback(() => undefined); // expect: CR-24
}

export const saved = setTimeout; // expect: CR-24
export const list = [requestAnimationFrame]; // expect: CR-24
export const bag = { setTimeout }; // expect: CR-24

export function viaGlobalObject(): void {
  window.setTimeout(() => undefined, 1); // expect: CR-24
  globalThis.requestAnimationFrame(() => undefined); // expect: CR-24
  self['setInterval'](() => undefined, 1); // expect: CR-24
}

const { setTimeout: later } = window; // expect: CR-24
const { requestIdleCallback: idle, other } = globalThis; // expect: CR-24
export { later, idle, other };
