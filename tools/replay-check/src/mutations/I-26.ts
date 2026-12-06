// I-26 The bad record: the handover.fromStillBusy Turn it over. The first contact in the good record is true The second one is...false I'll flip both.
import type { Mutation } from '../../mutate.js';
import { dataOf, edit, where } from './edit.js';

const flip = (nth: number): Mutation['apply'] => (good) => {
  const { events, edited } = edit(good, where('handoff.delivered'), '交接', (e) => ({ data: { ...dataOf(e), fromStillBusy: dataOf(e).fromStillBusy !== true } }), nth);
  return { events, at: edited };
};

export const mutations: readonly Mutation[] = [
  { name: '交出者还有活却记成没活', apply: flip(0) },
  { name: '交出者没活了却记成还有活', apply: flip(1) },
];
