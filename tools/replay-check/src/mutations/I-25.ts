// I-25 的坏记录：改结果回传里证据的一项（11 第 6.2 节）。好记录里回传依次是拟方案、p1、被停下的 p2、p3 的委派。
import type { EventEnvelope, JsonValue } from '@product/protocol';
import { isPlainObject } from '@product/protocol';
import type { Mutation } from '../../mutate.js';
import { dataOf, edit, where } from './edit.js';

const objectOf = (value: JsonValue | undefined): Record<string, JsonValue> => (isPlainObject(value) ? (value as Record<string, JsonValue>) : {});

const change = (nth: number, what: (evidence: Record<string, JsonValue>) => Record<string, JsonValue>): Mutation['apply'] => (good) => {
  const { events, edited } = edit(good, where('assignment.reported'), '结果回传', (e: EventEnvelope) => {
    const data = dataOf(e);
    return { data: { ...data, evidence: what(objectOf(data.evidence)) } };
  }, nth);
  return { events, at: edited };
};

export const mutations: readonly Mutation[] = [
  {
    name: '工具调用次数多记一次',
    apply: change(1, (evidence) => {
      const tools = objectOf(evidence.tools);
      return { ...evidence, tools: { ...tools, total: Number(tools.total) + 1 } };
    }),
  },
  { name: '删掉值得注意的调用', apply: change(3, (evidence) => ({ ...evidence, notable: [] })) },
  {
    name: '窗口截到第一条，后面的调用不算',
    apply: change(0, (evidence) => {
      const window = objectOf(evidence.window);
      return { ...evidence, window: { ...window, toSeq: window.fromSeq ?? 0 } };
    }),
  },
];
