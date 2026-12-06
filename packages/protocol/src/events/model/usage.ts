// Usage and costs (Section 11.1, 11.3): usage.recorded, model.call_finished, provider.connection_tested Use it all. Only by...model.ts Quote and transfer.
import type { EpochMs } from '../../envelope.js';
import { array, integer, named, object, oneOf, optional, refine, string, union, type Schema } from '../../schema.js';
import { clockTime, epochMs, modelRef, type ModelRef } from '../shared.js';

const count = integer({ min: 0 });

/** One millionth of currency units, integer (03 Sections 11.3; 01 Section 7.5).*/
export type Micros = number;
const micros = integer({ min: 0 });

/** Uniform usage (03 Section 11.1): input ≥ cacheRead + cacheWrite, output ≥ reasoning If not established, keep the same record and add anomaly So we don't check here.*/
export interface Usage {
  input: number; output: number; cacheRead: number; cacheWrite: number; reasoning: number;
  cacheWriteLong?: number;
  quality: 'reported' | 'partial' | 'missing';
  anomalies?: string[];
}
export const usage: Schema<Usage> = named('Usage', object({
  input: count, output: count, cacheRead: count, cacheWrite: count, reasoning: count, cacheWriteLong: optional(count),
  quality: oneOf(['reported', 'partial', 'missing']), anomalies: optional(array(string())),
}));

/** Source of price (03 § 11.3). 5*/
export interface PriceSourceRef { kind: 'catalog' | 'manual'; sourceId: string; version: string; fetchedAt?: EpochMs; enteredAt?: EpochMs; note?: string }
const priceSourceFields = {
  kind: oneOf(['catalog', 'manual']), sourceId: string({ minLength: 1 }), version: string({ minLength: 1 }),
  fetchedAt: optional(epochMs), enteredAt: optional(epochMs), note: optional(string()),
};
export const priceSourceRef: Schema<PriceSourceRef> = named('PriceSourceRef', object(priceSourceFields));

/** (iii) The price of a model (Section 11.3 of 03); prices.setManual Request body is {entries: PriceEntry[ ]}(08 §6 )CostEstimate.lines.item Remove perMTok The key.*/
export interface PriceEntry {
  model: ModelRef | { catalogProvider: string; modelId: string };
  currency: string;                                  // 'USD'、'CNY'
  perMTok: { input: Micros; output: Micros; cacheRead?: Micros; cacheWrite?: Micros; cacheWriteLong?: Micros; reasoning?: Micros };   // Per million token
  tiers?: { aboveInputTokens: number; perMTok: Partial<PriceEntry['perMTok']> }[];   // Reload the current call.
  timeOfDay?: PriceTimeOfDay;
  source: PriceSourceRef;
}
/**
 * Multiplication of the time period (03 § 11.3):
 * 1. weekdays: Integers 1 to 7, 1 = Monday... 7 = Sunday (integer)ISO 8601, with ScheduleSpec Same) No empty, no repetition.
 * 2. utcOffset: Fixed offset ±HH:MM From 12:00 to 14:00, no matter what summer time; the number of days and points of the week.
 * 3. from, to: 24 hours HH:MM, the time period is [...]from, to); from From 00:00 to 23:59, to From 00:01 to 2400, from Must be before to Two pieces across the zero.
 * 4. Multiplication rate: by model.call_started Time, picture.windows The first week and the moment are right.permille It's not working.basePermille.
 * 5. Two parts are non-negative, 1000 = original price.
*/
export interface PriceTimeOfDay { utcOffset: string; basePermille: number; windows: { weekdays: number[]; from: string; to: string; permille: number }[] }
const nonEmpty = string({ minLength: 1 });
const optionalPerMTok = {
  input: optional(micros), output: optional(micros), cacheRead: optional(micros), cacheWrite: optional(micros), cacheWriteLong: optional(micros), reasoning: optional(micros),
};
const offsetMinutes = (offset: string): number => (offset.startsWith('-') ? -1 : 1) * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(4, 6)));
const utcOffset = refine(string({ pattern: /^[+-]\d{2}:[0-5]\d$/ }), '-12:00 至 +14:00（Z-420）', (offset) => offsetMinutes(offset) >= -720 && offsetMinutes(offset) <= 840);
const clockEnd = refine(string({ pattern: /^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/ }), '00:01 至 24:00（Z-420）', (to) => to !== '00:00');
const weekdays = refine(array(integer({ min: 1, max: 7 }), { minLength: 1 }), '星期不重复（Z-420）', (days) => new Set(days).size === days.length);
const priceWindow = refine(
  object({ weekdays, from: clockTime, to: clockEnd, permille: count }),
  'from 早于 to，跨零点的拆成两条（Z-420）',
  (window) => window.from < window.to,
);
export const priceTimeOfDay: Schema<PriceTimeOfDay> = named('PriceTimeOfDay', object({ utcOffset, basePermille: count, windows: array(priceWindow) }));
// (iii) The time period is stated in the same manner (Section 11.3 of the present report); plugins/models Read the directory file, prices.setManual This is the one for the request.
export const priceEntry: Schema<PriceEntry> = named('PriceEntry', object({
  model: union(modelRef, object({ catalogProvider: nonEmpty, modelId: nonEmpty })),
  currency: nonEmpty,
  perMTok: object({ ...optionalPerMTok, input: micros, output: micros }),
  tiers: optional(array(object({ aboveInputTokens: count, perMTok: object(optionalPerMTok) }))),
  timeOfDay: optional(priceTimeOfDay),
  source: priceSourceRef,
}));

/** Cost estimates for one call (03 Section 11.3)lines[].item Yes.PriceEntry['perMTok'"" Keys.*/
export interface CostEstimate {
  amountMicros: Micros; currency: string;
  priceRef: PriceSourceRef & { tier?: number; timePermille?: number };
  lines: { item: 'input' | 'output' | 'cacheRead' | 'cacheWrite' | 'cacheWriteLong' | 'reasoning'; tokens: number; perMTok: Micros }[];
  assumptions: string[];
}
export const costEstimate: Schema<CostEstimate> = named('CostEstimate', object({
  amountMicros: micros, currency: string({ minLength: 1 }),
  priceRef: object({ ...priceSourceFields, tier: optional(count), timePermille: optional(count) }),
  lines: array(object({ item: oneOf(['input', 'output', 'cacheRead', 'cacheWrite', 'cacheWriteLong', 'reasoning']), tokens: count, perMTok: micros })),
  assumptions: array(string()),
}));
