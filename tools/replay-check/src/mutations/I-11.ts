// I-11 Bad record: the end event that the model calls replaced the object (starts uncompleted); the tool calls one more end; the scheduled retest is not finished.
import type { Mutation } from '../../mutate.js';
import { dataOf, edit, seqOf, where, type Match } from './edit.js';

const retried: Match = (e) => e.type === 'model.call_started' && typeof dataOf(e).retryOf === 'string';

export const mutations: readonly Mutation[] = [
  {
    name: '模型调用的结束换了对象',
    apply(good) {
      const finished = good.find(where('model.call_finished'));
      const callId = finished === undefined ? null : (dataOf(finished).callId ?? null);
      const { events } = edit(good, where('model.call_finished'), '模型调用结束', (e) => ({ data: { ...dataOf(e), callId: 'mdl_7ZZZZZZZZZZZZZZZZZZZZZZZZZ' } }));
      return { events, at: seqOf(good, where('model.call_started', 'callId', callId), '模型调用开始') };
    },
  },
  {
    name: '工具调用两个结束',
    apply(good) {
      const delta = good.find(where('tool.output_delta'));
      const toolCallId = delta === undefined ? null : (dataOf(delta).toolCallId ?? null);
      const { events } = edit(good, where('tool.output_delta'), '工具输出片段', () => ({ type: 'tool.call_interrupted', data: { toolCallId, outcome: 'unknown' } }));
      return { events, at: seqOf(good, where('tool.call_finished', 'toolCallId', toolCallId), '工具调用结束') };
    },
  },
  {
    name: '排定的重试没有收尾',
    apply(good) {
      const retry = good.find(retried);
      const callId = retry === undefined ? null : (dataOf(retry).retryOf ?? null);
      const { events } = edit(good, retried, '重试的模型调用', (e) => ({ data: { ...dataOf(e), retryOf: undefined } }));
      return { events, at: seqOf(good, where('model.retry_scheduled', 'callId', callId), '排定重试') };
    },
  },
];
