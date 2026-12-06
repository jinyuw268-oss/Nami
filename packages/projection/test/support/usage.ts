// The following is a small sample of events shared with the use and budget: run Open it.I-04 (a) Based on the examination; recorded, budgetSet, warned, reached Zhu usage.:: Events
import type { EventEnvelope, EventType, JsonValue } from '@product/protocol';
import { createWorldProjection, type WorldState } from '../../src/world.js';
import type { Projected } from '../../src/projection.js';
import { event } from './events.js';

export const ULID = '01ARYZ6S41TSV4RRFFQ69G5F';
export const ROOT = `tsk_${ULID}R0`;
export const ROOT2 = `tsk_${ULID}R1`;
export const A = `agt_${ULID}A1`;
export const B = `agt_${ULID}A2`;
export const ASG = `asg_${ULID}S1`;
export const MODEL = { providerId: 'fake', modelId: 'm' };
export const callId = (n: number): string => `mdl_${ULID}C${n}`;
export const DAY1_START = 1_731_369_600_000;   // 2024-11-12T00:00:00Z
export const DAY1_END = 1_731_455_999_999;     // 2024-11-12T23:59:59.999Z
export const DAY2_START = 1_731_456_000_000;   // 2024-11-13T00:00:00Z

export type Step = [EventType, JsonValue] | [EventType, JsonValue, Partial<EventEnvelope>];
export function run(steps: readonly Step[]): Projected<WorldState> {
  const projection = createWorldProjection({ checkBasis: true });
  return steps.reduce((state, [type, data, extra], i): Projected<WorldState> => projection.apply(state, { ...event(i + 1, type, data), ...extra }), projection.initial());
}

export const price = (amountMicros: number, currency = 'USD'): JsonValue => ({
  amountMicros, currency, priceRef: { kind: 'catalog', sourceId: 'models.dev', version: '1' }, lines: [], assumptions: [],
});
interface Over { n?: number; agentId?: string | null; cost?: JsonValue; purpose?: string; quality?: string; costMissing?: string; input?: number; output?: number }
export function recorded(over: Over = {}, extra: Partial<EventEnvelope> = { scope: { rootTaskId: ROOT, agentId: A } }): Step {
  const { n = 1, agentId = A, cost = price(1_000), purpose = 'step', quality = 'reported', costMissing, input = 100, output = 20 } = over;
  return ['usage.recorded', {
    callId: callId(n), ...(agentId === null ? {} : { agentId }), tokens: { input, output, cacheRead: 10, cacheWrite: 5, reasoning: 2 },
    cost, modelRef: MODEL, purpose, quality, ...(costMissing === undefined ? {} : { costMissing }),
  }, extra];
}
export const budgetSet = (limitMicros: number, over: Record<string, JsonValue> = {}, rootTaskId = ROOT): Step => ['usage.budget_set', {
  rootTaskId, limitMicros, currency: 'CNY', warnPermille: 800, fxRates: {}, cleared: false, ...over,
}];
export const warned = (spentMicros: number): Step => ['usage.budget_warned', { rootTaskId: ROOT, limitMicros: 10_000, currency: 'CNY', spentMicros }];
export const reached = (spentMicros: number): Step => ['usage.budget_reached', { rootTaskId: ROOT, limitMicros: 10_000, currency: 'CNY', spentMicros, lastCallId: callId(1) }];

