// 用量与费用（03 第 11.1、11.3 节）：usage.recorded、model.call_finished、provider.connection_tested 都要用。只由 ../model.ts 引用并转出。
import type { EpochMs } from '../../envelope.js';
import { array, integer, named, object, oneOf, optional, refine, string, union, type Schema } from '../../schema.js';
import { clockTime, epochMs, modelRef, type ModelRef } from '../shared.js';

const count = integer({ min: 0 });

/** 百万分之一货币单位，整数（03 第 11.3 节；01 第 7.5 节）。 */
export type Micros = number;
const micros = integer({ min: 0 });

/** 统一的用量（03 第 11.1 节）：input ≥ cacheRead + cacheWrite、output ≥ reasoning 不成立时原样记录并加 anomaly，所以这里不查。 */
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

/** 价格来源（03 第 11.3 节）。 */
export interface PriceSourceRef { kind: 'catalog' | 'manual'; sourceId: string; version: string; fetchedAt?: EpochMs; enteredAt?: EpochMs; note?: string }
const priceSourceFields = {
  kind: oneOf(['catalog', 'manual']), sourceId: string({ minLength: 1 }), version: string({ minLength: 1 }),
  fetchedAt: optional(epochMs), enteredAt: optional(epochMs), note: optional(string()),
};
export const priceSourceRef: Schema<PriceSourceRef> = named('PriceSourceRef', object(priceSourceFields));

/** 一个模型的价格（03 第 11.3 节）；prices.setManual 的请求体是 { entries: PriceEntry[] }（08 第 6 节）。CostEstimate.lines.item 取 perMTok 的键。 */
export interface PriceEntry {
  model: ModelRef | { catalogProvider: string; modelId: string };
  currency: string;                                  // 'USD'、'CNY'
  perMTok: { input: Micros; output: Micros; cacheRead?: Micros; cacheWrite?: Micros; cacheWriteLong?: Micros; reasoning?: Micros };   // 每百万 token
  tiers?: { aboveInputTokens: number; perMTok: Partial<PriceEntry['perMTok']> }[];   // 按这次调用的输入量整次换档
  timeOfDay?: PriceTimeOfDay;
  source: PriceSourceRef;
}
/**
 * 按时段的倍率（03 第 11.3 节）：
 * 1. weekdays：整数 1 至 7，1 = 周一 … 7 = 周日（ISO 8601，与 ScheduleSpec 一样），不空、不重复。
 * 2. utcOffset：固定偏移 ±HH:MM，-12:00 至 +14:00，不管夏令时；星期几和几点都按它算。
 * 3. from、to：24 小时制 HH:MM，时段是 [from, to)；from 为 00:00 至 23:59，to 为 00:01 至 24:00，from 必须早于 to，跨零点的拆成两条。
 * 4. 取倍率：按 model.call_started 的时间，照 windows 的先后取第一条星期和时刻都对上的 permille；都对不上用 basePermille。
 * 5. 两个千分比都是非负整数，1000 = 原价。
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
// 时段的写法照 （03 第 11.3 节）；plugins/models 读目录文件、prices.setManual 收请求体都用这一份。
export const priceEntry: Schema<PriceEntry> = named('PriceEntry', object({
  model: union(modelRef, object({ catalogProvider: nonEmpty, modelId: nonEmpty })),
  currency: nonEmpty,
  perMTok: object({ ...optionalPerMTok, input: micros, output: micros }),
  tiers: optional(array(object({ aboveInputTokens: count, perMTok: object(optionalPerMTok) }))),
  timeOfDay: optional(priceTimeOfDay),
  source: priceSourceRef,
}));

/** 一次调用的费用估算（03 第 11.3 节）。lines[].item 是 PriceEntry['perMTok'] 的键。 */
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
