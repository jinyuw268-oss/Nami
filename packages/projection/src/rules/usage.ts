// Rule of calculation for volume versus budget (03 Section 11.5 UsageState, 12 BudgetState: Only by usage.:: The event is calculated; the price sheet is not read and the cost has been calculated by the party writing the event in the currency (see table).cost.amountMicros).
// 03 Undefined. Here are the provisional places (refer to separate text, until the architect determines):
// 1 Call to which root task: event scope The root mission, if not the mission.scope I'm not the one who sent you this.Agent The seats that were occupied were owned by none of them, but in the first place.byAgent.
// ② purpose Yes test (connecting test) Only in tests;the initiator is a plugin (actor.kind=plugin♪ I'm just going in ♪byPlugin I'm not sure if I'm going to do anything.Agent Budget. 23
// 3 No price (no price)cost Yes null Remember unpriced, the service provider does not give the amount (quality=missing or costMissing=usage_missing Remember usageMissing There's no overlap.
// 4 The budget "sprung" is always calculated: this is the root mission.byRootTask) Total in currency x current exchange rate, equivalent to 1; per usage, change in budget
//    (ceiling, currency, alarm line, exchange rate) are recalculated without opening value and not added up; the exchange rate is then multiplied, so the error in the rounding is not present.
//    uncovered Three different lines: unpriced, usageMissing The blogger says that the project is not a project of the government, but that it is a project of the government.noFxRate (currency without exchange rate, amount in currency)
// 5 Changed the ceiling or currency, warnedAt, reachedAt Clear (03: change of ceiling to again to again alert to reach again); change only to the alert line or to the reservation of the exchange rate...
// 6 Foreign currency translation: amounts x exchange rate ÷ 1_000_000 rounded to the integer (one in all currencies).
// ⑦ spentMicros The basis of this is two: the most recent entry of this mission.usage.recorded+ the latest budget change (budget, cap, currency change, alarm line)
//    I'm changing the exchange rate.usage.budget_set); only the latter when they have not yet been used... every recalculation changes the basis; the value remains the same.since Don't move.changedAt I'm writing about the latest budget change.
// ⑧ UsageTotals.last Value 0 means the amount not yet used (tests)
import { isPlainObject, type AgentId, type AssignmentId, type EpochMs, type EventEnvelope, type Micros, type PluginId, type Seq, type TaskId, type UsageRecordedData } from '@product/protocol';
import type { Projector } from '../projection.js';
import { track, type Tracked } from '../tracked.js';
import type { AgentState } from './agents.js';
import type { AssignmentState } from './assignments.js';
import { asCore } from './core.js';

export interface UsageTokens { input: number; output: number; cacheRead: number; cacheWrite: number; reasoning: number }

export interface UsageTotals {
  calls: number; tokens: UsageTokens;
  /** Cumulative in currencies.*/
  cost: Record<string, Micros>;
  /** Number of calls without price, number of calls not given by the service provider.*/
  unpriced: number; usageMissing: number;
  /** Mandate: Latest usage.recorded;value 0 = not yet.*/
  last: Tracked<Seq>;
}

export interface BudgetState {
  limitMicros: Micros; currency: string; warnPermille: number; fxRates: Record<string, Micros>;
  /** Cumulative amount converted to budget currency.*/
  spentMicros: Tracked<Micros>;
  /** Uncounted, separate: no price calls, no service provider calls the amount of the amount of the exchange rate (in currency, the original unit of the currency).*/
  uncovered: { unpriced: number; usageMissing: number; noFxRate: Record<string, Micros> };
  /** The last one to change the budget.usage.budget_set, and then click the spentMicros The basis of the project.*/
  changedAt: Seq;
  /** This is the first time that this ceiling has reached the threshold.usage.budget_warned, usage.budget_reached The serial number.*/
  warnedAt?: Seq; reachedAt?: Seq;
}

export interface PluginUsage { total: UsageTotals; byUtcDay: Record<string, UsageTotals> }

export interface UsageState {
  byRootTask: Record<TaskId, UsageTotals>;
  /** Agent All history.*/
  byAgent: Record<AgentId, UsageTotals>;
  /** Task View Press Agent Minutes.*/
  byRootTaskAgent: Record<TaskId, Record<AgentId, UsageTotals>>;
  /** Connection testing.*/
  tests: UsageTotals;
  /** = No ceiling (03 § 12), no matter how it comes.*/
  budgets: Record<TaskId, BudgetState>;
  /** Call as plugin; date is YYYY-MM-DD Press UTC Cut, extrapolation is irrelevant to the time zone.*/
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

/** Data format is not correct (no tokens, cost Yes.I-02 It's not a miscalculation.I-04 I'm gonna need a complete record.*/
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

/** Calendar date YYYY-MM-DD (UTC: No need Date, pure integer calculation (calculation does not read the clock, does not depend on the operating environment of the time zone).*/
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

/** Foreign currency converted into budget currency: Amount x Exchange rate ÷1_000_000 rounded; used BigInt I'm not gonna get a big one to use the float.*/
function convert(amountMicros: Micros, rate: Micros): Micros {
  return Number((BigInt(amountMicros) * BigInt(rate) + 500_000n) / 1_000_000n);
}

/** Expensed and uncounted: exchange rates calculated by the sum of the sum of the currency and the budget of the mission.*/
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
