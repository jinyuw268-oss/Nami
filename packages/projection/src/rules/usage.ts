// 用量与预算的推算规则（03 第 11.5 节 UsageState、第 12 节 BudgetState）：只由 usage.* 事件推算；不读价格表，费用已由写事件的一方按币种算好（cost.amountMicros）。
// 03 没写清、这里暂定的几处（回复里另列，等架构师定）：
// ① 一次调用归哪个根任务：事件 scope 的根任务，没有就取 scope 里委派所属的、再没有就取这个 Agent 当时占着的席位所属的；都没有就只进 byAgent。
// ② purpose 为 test（连接测试）只进 tests；发起者是插件（actor.kind=plugin）的只进 byPlugin；这两种都不进任务、Agent、预算。
// ③ 没有价格（cost 为 null）记 unpriced，服务商没给用量（quality=missing 或 costMissing=usage_missing）记 usageMissing，两者不重叠。
// ④ 预算的“已花”始终是算出来的：这个根任务（byRootTask）按币种的花费合计 × 现在的汇率，同币种汇率为 1；每来一条用量、每改一次预算
//    （上限、币种、提醒线、汇率）都重算，不存初值、不逐笔累加；合计以后再乘汇率，所以逐笔取整的误差不存在。
//    uncovered 分三样：unpriced、usageMissing（取这个根任务已有的两个计数）、noFxRate（没有汇率的币种，按币种记金额）。
// ⑤ 改了上限或币种，warnedAt、reachedAt 清掉（03：改了上限后可以再次提醒、再次到达）；只改提醒线或汇率的保留。
// ⑥ 外币折算：金额 × 汇率 ÷ 1_000_000，四舍五入到整数（按币种的合计算一次）。
// ⑦ spentMicros 的依据放两条：这个根任务最近一条计入的 usage.recorded，加最近一条改预算的事件（设预算、改上限、改币种、改提醒线
//    改汇率都是 usage.budget_set）；还没有用量时只有后者。每次重算都换依据；值没变，since 不动。changedAt 记最近一条改预算的事件。
// ⑧ UsageTotals.last 的值 0 表示还没有用量（tests 的初值）。
import { isPlainObject, type AgentId, type AssignmentId, type EpochMs, type EventEnvelope, type Micros, type PluginId, type Seq, type TaskId, type UsageRecordedData } from '@product/protocol';
import type { Projector } from '../projection.js';
import { track, type Tracked } from '../tracked.js';
import type { AgentState } from './agents.js';
import type { AssignmentState } from './assignments.js';
import { asCore } from './core.js';

export interface UsageTokens { input: number; output: number; cacheRead: number; cacheWrite: number; reasoning: number }

export interface UsageTotals {
  calls: number; tokens: UsageTokens;
  /** 按币种分别累计。 */
  cost: Record<string, Micros>;
  /** 没有价格的调用次数、服务商没给用量的调用次数。 */
  unpriced: number; usageMissing: number;
  /** 依据：最近一条 usage.recorded；值 0 = 还没有。 */
  last: Tracked<Seq>;
}

export interface BudgetState {
  limitMicros: Micros; currency: string; warnPermille: number; fxRates: Record<string, Micros>;
  /** 已折算进预算币种的累计。 */
  spentMicros: Tracked<Micros>;
  /** 没算进去的，分开记：没有价格的调用次数、服务商没给用量的调用次数、外币没设汇率的金额（按币种，该币种的原单位）。 */
  uncovered: { unpriced: number; usageMissing: number; noFxRate: Record<string, Micros> };
  /** 最近一条改预算的 usage.budget_set 的序号（spentMicros 的依据之一）。 */
  changedAt: Seq;
  /** 当前这个上限下，累计第一次达到提醒线、上限的 usage.budget_warned、usage.budget_reached 的序号。 */
  warnedAt?: Seq; reachedAt?: Seq;
}

export interface PluginUsage { total: UsageTotals; byUtcDay: Record<string, UsageTotals> }

export interface UsageState {
  byRootTask: Record<TaskId, UsageTotals>;
  /** Agent 的全部历史。 */
  byAgent: Record<AgentId, UsageTotals>;
  /** 任务视图按 Agent 分。 */
  byRootTaskAgent: Record<TaskId, Record<AgentId, UsageTotals>>;
  /** 连接测试。 */
  tests: UsageTotals;
  /** 不存在 = 不设上限（03 第 12 节），不分怎么来的。 */
  budgets: Record<TaskId, BudgetState>;
  /** 以插件名义的调用；日期是 YYYY-MM-DD，按 UTC 切分，推算与时区无关。 */
  byPlugin: Record<PluginId, PluginUsage>;
}

interface Before { agents: Record<string, AgentState>; assignments: Record<string, AssignmentState> }

const ZERO_TOKENS: UsageTokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 };
const NOTHING_YET: Tracked<Seq> = { value: 0, since: 0, basis: [] };

function emptyTotals(): UsageTotals {
  return { calls: 0, tokens: ZERO_TOKENS, cost: {}, unpriced: 0, usageMissing: 0, last: NOTHING_YET };
}

function missingUsage(d: UsageRecordedData): boolean {
  return d.costMissing === 'usage_missing' || d.quality === 'missing';
}

/** 数据格式不对（没有 tokens、cost，是 I-02 的事）时按零用量、没价格算，推算不因此出错（I-04 要能推完整份记录）。 */
function numberAt(record: unknown, key: string): number {
  const value = isPlainObject(record) ? record[key] : undefined;
  return typeof value === 'number' ? value : 0;
}

function costOf(d: UsageRecordedData): { currency: string; amountMicros: Micros } | null {
  const cost: unknown = d.cost;
  if (!isPlainObject(cost) || typeof cost['currency'] !== 'string' || typeof cost['amountMicros'] !== 'number') return null;
  return { currency: cost['currency'], amountMicros: cost['amountMicros'] };
}

function accumulate(totals: UsageTotals | undefined, d: UsageRecordedData, e: EventEnvelope): UsageTotals {
  const base = totals ?? emptyTotals();
  const lost = missingUsage(d);
  const cost = lost ? null : costOf(d);
  const tokens: unknown = d.tokens;
  return {
    calls: base.calls + 1,
    tokens: {
      input: base.tokens.input + numberAt(tokens, 'input'), output: base.tokens.output + numberAt(tokens, 'output'),
      cacheRead: base.tokens.cacheRead + numberAt(tokens, 'cacheRead'), cacheWrite: base.tokens.cacheWrite + numberAt(tokens, 'cacheWrite'),
      reasoning: base.tokens.reasoning + numberAt(tokens, 'reasoning'),
    },
    cost: cost === null ? base.cost : { ...base.cost, [cost.currency]: (base.cost[cost.currency] ?? 0) + cost.amountMicros },
    unpriced: base.unpriced + (!lost && cost === null ? 1 : 0),
    usageMissing: base.usageMissing + (lost ? 1 : 0),
    last: track(e.seq, e),
  };
}

/** 公历日期 YYYY-MM-DD（UTC）：不用 Date，纯整数运算（推算不读时钟，也不依赖运行环境的时区）。 */
export function utcDay(ts: EpochMs): string {
  const z = Math.floor(ts / 86_400_000) + 719_468;
  const era = Math.floor(z / 146_097);
  const dayOfEra = z - era * 146_097;
  const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1_460) + Math.floor(dayOfEra / 36_524) - Math.floor(dayOfEra / 146_096)) / 365);
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const shifted = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * shifted + 2) / 5) + 1;
  const month = shifted < 10 ? shifted + 3 : shifted - 9;
  const year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function rootOf(d: UsageRecordedData, e: EventEnvelope, before: Before): TaskId | undefined {
  if (e.scope.rootTaskId !== undefined) return e.scope.rootTaskId;
  const seat = d.agentId === undefined ? undefined : before.agents[d.agentId]?.seat.value;
  const assignmentId: AssignmentId | undefined = e.scope.assignmentId ?? seat ?? undefined;
  return assignmentId === undefined ? undefined : before.assignments[assignmentId]?.rootTaskId;
}

/** 外币折成预算币种：金额 × 汇率 ÷ 1_000_000，四舍五入；用 BigInt 免得大金额乘出浮点误差。 */
function convert(amountMicros: Micros, rate: Micros): Micros {
  return Number((BigInt(amountMicros) * BigInt(rate) + 500_000n) / 1_000_000n);
}

/** 已花和未计入：由这个根任务按币种的合计和预算的币种、汇率算出来。 */
function settle(budget: BudgetState, totals: UsageTotals | undefined, e: EventEnvelope): BudgetState {
  const lastUsage = totals === undefined || totals.calls === 0 ? [] : [totals.last.value];
  const noFxRate: Record<string, Micros> = {};
  let spent = 0;
  for (const code of Object.keys(totals?.cost ?? {}).sort()) {
    const amount = totals?.cost[code] ?? 0;
    const rate = code === budget.currency ? 1_000_000 : budget.fxRates[code];
    if (rate === undefined) noFxRate[code] = amount;
    else spent += rate === 1_000_000 ? amount : convert(amount, rate);
  }
  return {
    ...budget,
    spentMicros: { ...track(spent, e, budget.changedAt, ...lastUsage), since: budget.spentMicros.value === spent ? budget.spentMicros.since : e.ts },
    uncovered: { unpriced: totals?.unpriced ?? 0, usageMissing: totals?.usageMissing ?? 0, noFxRate },
  };
}

function recorded(state: UsageState, d: UsageRecordedData, e: EventEnvelope, before: Before): UsageState {
  if (e.actor.kind === 'plugin') {
    const entry = state.byPlugin[e.actor.pluginId];
    const day = utcDay(e.ts);
    return {
      ...state,
      byPlugin: { ...state.byPlugin, [e.actor.pluginId]: { total: accumulate(entry?.total, d, e), byUtcDay: { ...entry?.byUtcDay, [day]: accumulate(entry?.byUtcDay[day], d, e) } } },
    };
  }
  if (d.purpose === 'test') return { ...state, tests: accumulate(state.tests, d, e) };
  const root = rootOf(d, e, before);
  const agent = d.agentId;
  const budget = root === undefined ? undefined : state.budgets[root];
  const rootTotals = root === undefined ? undefined : accumulate(state.byRootTask[root], d, e);
  return {
    ...state,
    ...(root === undefined ? {} : { byRootTask: { ...state.byRootTask, [root]: rootTotals } }),
    ...(agent === undefined ? {} : { byAgent: { ...state.byAgent, [agent]: accumulate(state.byAgent[agent], d, e) } }),
    ...(root === undefined || agent === undefined
      ? {}
      : { byRootTaskAgent: { ...state.byRootTaskAgent, [root]: { ...state.byRootTaskAgent[root], [agent]: accumulate(state.byRootTaskAgent[root]?.[agent], d, e) } } }),
    ...(root === undefined || budget === undefined ? {} : { budgets: { ...state.budgets, [root]: settle(budget, rootTotals, e) } }),
  };
}

function withoutBudget(budgets: Record<TaskId, BudgetState>, rootTaskId: TaskId): Record<TaskId, BudgetState> {
  const next: Record<TaskId, BudgetState> = {};
  for (const key of Object.keys(budgets).sort()) {
    const budget = budgets[key as TaskId];
    if (key !== rootTaskId && budget !== undefined) next[key as TaskId] = budget;
  }
  return next;
}

function applyEvent(state: UsageState, event: EventEnvelope, before: Before): UsageState {
  const e = asCore(event);
  switch (e.type) {
    case 'usage.recorded': return recorded(state, e.data, e, before);
    case 'usage.budget_set': {
      const d = e.data;
      const previous = state.budgets[d.rootTaskId];
      if (d.cleared) return previous === undefined ? state : { ...state, budgets: withoutBudget(state.budgets, d.rootTaskId) };
      const sameLimit = previous !== undefined && previous.limitMicros === d.limitMicros && previous.currency === d.currency;
      const kept = previous !== undefined && previous.currency === d.currency ? previous : undefined;
      const next = settle({
        limitMicros: d.limitMicros, currency: d.currency, warnPermille: d.warnPermille, fxRates: d.fxRates,
        changedAt: e.seq, spentMicros: kept?.spentMicros ?? track(0, e), uncovered: { unpriced: 0, usageMissing: 0, noFxRate: {} },
        ...(sameLimit && previous.warnedAt !== undefined ? { warnedAt: previous.warnedAt } : {}),
        ...(sameLimit && previous.reachedAt !== undefined ? { reachedAt: previous.reachedAt } : {}),
      }, state.byRootTask[d.rootTaskId], e);
      return { ...state, budgets: { ...state.budgets, [d.rootTaskId]: next } };
    }
    case 'usage.budget_warned':
    case 'usage.budget_reached': {
      const budget = state.budgets[e.data.rootTaskId];
      if (budget === undefined) return state;
      const marked = e.type === 'usage.budget_warned' ? { ...budget, warnedAt: e.seq } : { ...budget, reachedAt: e.seq };
      return { ...state, budgets: { ...state.budgets, [e.data.rootTaskId]: marked } };
    }
    default: return state;
  }
}

export const usage: Projector<UsageState, Before> = {
  name: 'usage', version: 3,
  initial: () => ({ byRootTask: {}, byAgent: {}, byRootTaskAgent: {}, tests: emptyTotals(), budgets: {}, byPlugin: {} }),
  apply: applyEvent,
};
