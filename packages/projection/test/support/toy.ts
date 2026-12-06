// 测框架用的两个小领域和一串随机事件：counts 按类型计数，latest 记每个 Agent 最近一条事件的类型（带依据）。
// 以 later. 开头的类型当作“本版本不认识”；v 为 1 的 toy.renamed 升到 v 2（模拟 01 第 5.3 节的上升转换）。
import { array, integer, object, record, string, type AgentId, type EventEnvelope, type EventType, type Schema } from '@product/protocol';
import type { Projected, Projector } from '../../src/projection.js';
import { track, type Tracked } from '../../src/tracked.js';
import { event } from './events.js';
import type { Rng } from './random.js';

export interface Toy { counts: Record<string, number>; latest: Record<string, Tracked<string>> }

export const counts: Projector<Record<string, number>> = {
  name: 'counts', version: 1,
  initial: () => ({}),
  apply(state, e) {
    if (!e.type.startsWith('toy.')) return state;
    const key = `${e.type}@${e.v}`;
    return { ...state, [key]: (state[key] ?? 0) + 1 };
  },
};

export const latest: Projector<Record<string, Tracked<string>>> = {
  name: 'latest', version: 1,
  initial: () => ({}),
  apply(state, e) {
    const agent = e.scope.agentId;
    if (agent === undefined) return state;
    const previous = state[agent];
    if (previous !== undefined && previous.value === e.type) return state;
    return { ...state, [agent]: track(e.type, e) };
  },
};

export function recognize(e: EventEnvelope): EventEnvelope | undefined {
  if (e.type.startsWith('later.')) return undefined;
  return e.type === 'toy.renamed' && e.v === 1 ? { ...e, v: 2 } : e;
}

export const toySchema: Schema<Projected<Toy>> = object({
  headSeq: integer(), projectionVersion: string(), unknownEventCount: integer(),
  counts: record(integer()),
  latest: record(object({ value: string(), since: integer(), basis: array(integer()) })),
});

const TYPES: readonly EventType[] = ['toy.a', 'toy.b', 'toy.renamed', 'later.thing', 'service.started'];
const AGENTS: readonly (AgentId | undefined)[] = [undefined, 'agt_01ARYZ6S41TSV4RRFFQ69G5FAA', 'agt_01ARYZ6S41TSV4RRFFQ69G5FAB'];

/** count 条事件，序号递增、中间可以有空号，时间随序号走。 */
export function randomEvents(r: Rng, count: number): EventEnvelope[] {
  const events: EventEnvelope[] = [];
  let seq = 0;
  for (let i = 0; i < count; i += 1) {
    seq += 1 + r.int(3);
    events.push(event(seq, r.pick(TYPES), { n: r.int(100) }, AGENTS[r.int(AGENTS.length)]));
  }
  return events;
}
