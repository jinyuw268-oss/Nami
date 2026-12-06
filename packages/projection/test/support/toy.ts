// Two small fields and a random sequence of events used for the monitoring framework: counts By type, latest Remember each one.Agent Type of recent event (with basis).
// Here.later.The first type is considered "not known in this version"; v With 1 toy.renamed Raise v 2 (Model 01 Section 5.3 upturn).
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

/** count The number of events, the number of serials, the number of spaces, the time, the number.*/
export function randomEvents(r: Rng, count: number): EventEnvelope[] {
  const events: EventEnvelope[] = [];
  let seq = 0;
  for (let i = 0; i < count; i += 1) {
    seq += 1 + r.int(3);
    events.push(event(seq, r.pick(TYPES), { n: r.int(100) }, AGENTS[r.int(AGENTS.length)]));
  }
  return events;
}
