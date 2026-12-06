// I-10 Bad record: the one under the default slot that was released directly without approval or authorization; the one under the default slot that was decentralized was replaced by a dispatch.
import type { Mutation } from '../../mutate.js';
import { dataOf, edit, type Match } from './edit.js';

const decidedAs = (decision: string): Match => (e) => e.type === 'policy.decided' && dataOf(e).decision === decision && dataOf(e).mode === 'workspace_auto';

export const mutations: readonly Mutation[] = [
  {
    name: '高风险类直接放行，没带批准',
    apply(good) {
      const { events, edited } = edit(good, decidedAs('ask'), '默认档先问的判定', (e) => ({ data: { ...dataOf(e), decision: 'allow', rule: 'allow.base', approvalId: undefined } }));
      return { events, at: edited };
    },
  },
  {
    name: '对外发送直接放行',
    apply(good) {
      const { events, edited } = edit(good, decidedAs('allow'), '默认档放行的判定', (e) => ({ data: { ...dataOf(e), category: 'send' } }));
      return { events, at: edited };
    },
  },
];
