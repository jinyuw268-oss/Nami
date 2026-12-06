// JSON.parse 只许出现在 packages/protocol/src/ 里
export const a = JSON.parse('{}'); // expect: CR-03
export const b = globalThis.JSON.parse('{}'); // expect: CR-03
export const c = JSON['parse']('{}'); // expect: CR-03
const { parse } = JSON; // expect: CR-03
export const d = ['1'].map(JSON.parse); // expect: CR-03
export const e = parse('{}');
