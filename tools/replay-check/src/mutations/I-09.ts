// I-09 的坏记录：付款判成先问（只能拒绝或交给你）；碰数据目录判成先问（只能拒绝）。改的是好记录里先问的那条判定，结果不变，只换类别。
import type { Mutation } from '../../mutate.js';
import { dataOf, edit, type Match } from './edit.js';

const asked: Match = (e) => e.type === 'policy.decided' && dataOf(e).decision === 'ask';

function recategorize(category: string): Mutation['apply'] {
  return (good) => {
    const { events, edited } = edit(good, asked, '先问的判定', (e) => {
      const data = dataOf(e);
      const actions = Array.isArray(data.actions) ? data.actions.map((action) => (typeof action === 'object' && action !== null && !Array.isArray(action) ? { ...action, category } : action)) : [];
      return { data: { ...data, category, actions } };
    });
    return { events, at: edited };
  };
}

export const mutations: readonly Mutation[] = [
  { name: '付款判成先问', apply: recategorize('payment') },
  { name: '碰数据目录判成先问', apply: recategorize('product_protected') },
];
