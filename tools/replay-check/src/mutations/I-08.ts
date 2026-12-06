// I-08 The negative record: no judgement begins; no advance approval begins; no refusal proceeds.
import type { Mutation } from '../../mutate.js';
import { dataOf, edit, seqOf, where, type Match } from './edit.js';

const decidedAs = (decision: string): Match => (e) => e.type === 'policy.decided' && dataOf(e).decision === decision && dataOf(e).toolCallId !== undefined;

function startedOf(events: Parameters<Mutation['apply']>[0], toolCallId: unknown): number {
  return seqOf(events, where('tool.call_started', 'toolCallId', typeof toolCallId === 'string' ? toolCallId : null), '工具调用开始');
}

export const mutations: readonly Mutation[] = [
  {
    name: '没有判定就开始',
    apply(good) {
      const allowed = good.find(decidedAs('allow'));
      const { events } = edit(good, decidedAs('allow'), '放行的判定', (e) => ({ data: { ...dataOf(e), toolCallId: 'tcl_7ZZZZZZZZZZZZZZZZZZZZZZZZZ' } }));
      return { events, at: startedOf(good, allowed === undefined ? undefined : dataOf(allowed).toolCallId) };
    },
  },
  {
    name: '先问被拒仍开始',
    apply(good) {
      const asked = good.find(decidedAs('ask'));
      const approvalId = asked === undefined ? undefined : dataOf(asked).approvalId;
      const { events } = edit(good, where('approval.resolved', 'approvalId', approvalId ?? null), '审批结果', (e) => ({ data: { ...dataOf(e), decision: 'denied' } }));
      return { events, at: startedOf(good, asked === undefined ? undefined : dataOf(asked).toolCallId) };
    },
  },
  {
    name: '判定为拒绝仍开始',
    apply(good) {
      const allowed = good.find(decidedAs('allow'));
      const { events } = edit(good, decidedAs('allow'), '放行的判定', (e) => ({ data: { ...dataOf(e), decision: 'deny' } }));
      return { events, at: startedOf(good, allowed === undefined ? undefined : dataOf(allowed).toolCallId) };
    },
  },
];
