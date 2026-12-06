// JSON.parse Only in the presence of a man.packages/protocol/src/Lee.
export const a = JSON.parse('{}'); // expect: CR-03
export const b = globalThis.JSON.parse('{}'); // expect: CR-03
export const c = JSON['parse']('{}'); // expect: CR-03
const { parse } = JSON; // expect: CR-03
export const d = ['1'].map(JSON.parse); // expect: CR-03
export const e = parse('{}');
