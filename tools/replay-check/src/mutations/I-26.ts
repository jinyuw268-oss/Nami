// I-26 的坏记录：把交接的 fromStillBusy 翻过来（11 第 6.2 节）。好记录里第一条交接是 true、第二条是 false，两种各翻一次。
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
