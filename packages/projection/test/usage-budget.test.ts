// Budget status (Section 12)BudgetState): usage.budget_set, budget_warned, budget_reached and usage.recorded The conversion, it's open.I-04 Based on the tests.
// The budget "disbursed" is always calculated: the task is combined in currency x the current exchange rate, and every change in the budget is recosted, not in starting value, not added up.
// The three-spectrums that were not included: no price, no amount of use (count), no exchange rate (value in currency).
// 03 The tests here are provisional.src/rules/usage.ts Start.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { A, ROOT, ROOT2, price, recorded, budgetSet, warned, reached, run } from './support/usage.js';

test('usage.budget_set 建预算：限额、币种、提醒线、汇率照抄，已花 0，没有未计入', () => {
  const state = run([budgetSet(10_000, { warnPermille: 900, fxRates: { USD: 7_100_000 } })]);
  assert.deepEqual(state.usage.budgets[ROOT], {
    limitMicros: 10_000, currency: 'CNY', warnPermille: 900, fxRates: { USD: 7_100_000 },
    changedAt: 1, spentMicros: { value: 0, since: 1_000, basis: [1] }, uncovered: { unpriced: 0, usageMissing: 0, noFxRate: {} },
  });
});

test('预算已花：同币种直接加；外币按汇率折（1 美元 = 7.1 元，四舍五入到整数）；没汇率的币种不加，金额记进 noFxRate；没价格的记 unpriced，没给用量的记 usageMissing（分开）', () => {
  const state = run([
    budgetSet(10_000_000, { fxRates: { USD: 7_100_000 } }),
    recorded({ n: 1, cost: price(1_000, 'CNY') }),
    recorded({ n: 2, cost: price(1_000_001, 'USD') }),
    recorded({ n: 3, cost: price(4_000, 'EUR') }),
    recorded({ n: 4, cost: price(5_000, 'EUR') }),
    recorded({ n: 5, cost: null, costMissing: 'no_price' }),
    recorded({ n: 6, cost: null, costMissing: 'usage_missing', quality: 'missing' }),
  ]);
  const budget = state.usage.budgets[ROOT];
  assert.ok(budget);
  assert.equal(budget.spentMicros.value, 1_000 + 7_100_007);
  assert.deepEqual(budget.spentMicros.basis, [1, 7], '依据：改预算的那条（1）加最近计入的用量（7）');
  assert.deepEqual(budget.uncovered, { unpriced: 1, usageMissing: 1, noFxRate: { EUR: 9_000 } });
  assert.equal(state.usage.byRootTask[ROOT]?.calls, 6);
});

test('预算算这个根任务的全部花费，含设预算之前的；连接测试、插件调用、别的根任务的不算', () => {
  const state = run([
    recorded({ n: 1, cost: price(9_000, 'CNY') }),
    budgetSet(100_000),
    recorded({ n: 2, cost: price(1_000, 'CNY') }),
    recorded({ n: 3, cost: price(2_000, 'CNY') }, { scope: { rootTaskId: ROOT2, agentId: A } }),
    recorded({ n: 4, cost: price(4_000, 'CNY'), purpose: 'test', agentId: null }, { scope: { rootTaskId: ROOT } }),
    recorded({ n: 5, cost: price(8_000, 'CNY'), agentId: null }, { scope: { rootTaskId: ROOT }, actor: { kind: 'plugin', pluginId: 'ext.helper' } }),
  ]);
  assert.equal(state.usage.budgets[ROOT]?.spentMicros.value, 10_000);
  assert.deepEqual(state.usage.budgets[ROOT]?.spentMicros.basis, [2, 3], '别的根任务、测试、插件的用量不进依据');
  assert.equal(state.usage.budgets[ROOT2], undefined);
});

test('设预算时已有的花费按币种折算：同币种直接加，外币乘汇率，没汇率的不加、金额记进 noFxRate，没价格和没给用量照实带过来', () => {
  const state = run([
    recorded({ n: 1, cost: price(1_000, 'CNY') }),
    recorded({ n: 2, cost: price(1_000_001, 'USD') }),
    recorded({ n: 3, cost: price(4_000, 'EUR') }),
    recorded({ n: 4, cost: price(5_000, 'EUR') }),
    recorded({ n: 5, cost: null, costMissing: 'no_price' }),
    recorded({ n: 6, cost: null, costMissing: 'usage_missing', quality: 'missing' }),
    recorded({ n: 7, cost: null, costMissing: 'usage_missing', quality: 'missing' }),
    budgetSet(10_000_000, { fxRates: { USD: 7_100_000 } }),
  ]);
  const budget = state.usage.budgets[ROOT];
  assert.equal(budget?.spentMicros.value, 1_000 + 7_100_007);
  assert.deepEqual(budget?.uncovered, { unpriced: 1, usageMissing: 2, noFxRate: { EUR: 9_000 } });
});

test('预算设在已经有花费的根任务上，再有新调用就接着加', () => {
  const state = run([recorded({ n: 1, cost: price(3_000, 'CNY') }), budgetSet(10_000), recorded({ n: 2, cost: price(500, 'CNY') })]);
  assert.equal(state.usage.budgets[ROOT]?.spentMicros.value, 3_500);
});

test('usage.budget_warned、usage.budget_reached 记下是哪一条（warnedAt、reachedAt）；没有预算的根任务上不建', () => {
  const state = run([budgetSet(10_000), recorded({ cost: price(8_000, 'CNY') }), warned(8_000), recorded({ n: 2, cost: price(2_500, 'CNY') }), reached(10_500)]);
  const budget = state.usage.budgets[ROOT];
  assert.equal(budget?.warnedAt, 3);
  assert.equal(budget?.reachedAt, 5);
  assert.equal(budget?.spentMicros.value, 10_500);
  assert.deepEqual(run([warned(1)]).usage.budgets, {});
});

test('改了上限（budget_set 再来一条）：已花的和未计入的照旧（重算结果一样），提醒、到达的标记清掉，之后可以再提醒、再到达', () => {
  const state = run([
    budgetSet(10_000, { fxRates: {} }), recorded({ cost: price(8_000, 'CNY') }), recorded({ n: 2, cost: price(1, 'EUR') }), warned(8_000), reached(10_000),
    budgetSet(20_000), warned(16_000),
  ]);
  const budget = state.usage.budgets[ROOT];
  assert.equal(budget?.limitMicros, 20_000);
  assert.equal(budget?.spentMicros.value, 8_000);
  assert.deepEqual(budget?.uncovered, { unpriced: 0, usageMissing: 0, noFxRate: { EUR: 1 } });
  assert.equal(budget?.warnedAt, 7);
  assert.equal(budget?.reachedAt, undefined);
});

test('汇率变了已花跟着变：改汇率重算已花，原来没汇率的币种有了汇率就从 noFxRate 挪进已花；合计后再乘汇率，不逐笔取整累加（Z-449）', () => {
  const state = run([
    budgetSet(10_000_000, { fxRates: { USD: 1_500_000 } }),
    recorded({ n: 1, cost: price(1, 'USD') }), recorded({ n: 2, cost: price(1, 'USD') }), recorded({ n: 3, cost: price(500, 'EUR') }),
  ]);
  assert.equal(state.usage.budgets[ROOT]?.spentMicros.value, 3, '两笔 1 微美元合计 2 乘 1.5 得 3，逐笔取整会得 4');
  assert.deepEqual(state.usage.budgets[ROOT]?.uncovered.noFxRate, { EUR: 500 });
  const changed = run([
    budgetSet(10_000_000, { fxRates: { USD: 1_500_000 } }),
    recorded({ n: 1, cost: price(1_000, 'USD') }), recorded({ n: 3, cost: price(500, 'EUR') }), recorded({ n: 4, cost: price(100, 'CNY') }),
    budgetSet(10_000_000, { fxRates: { USD: 2_000_000, EUR: 8_000_000 } }),
  ]);
  const budget = changed.usage.budgets[ROOT];
  assert.equal(budget?.spentMicros.value, 100 + 2_000 + 4_000);
  assert.deepEqual(budget?.spentMicros.basis, [4, 5], '最近一条用量（4）加这次改汇率的预算事件（5）');
  assert.deepEqual(budget?.uncovered.noFxRate, {});
});

test('只改提醒线或汇率、限额和币种没变：提醒、到达的标记保留', () => {
  const state = run([budgetSet(10_000), warned(8_000), reached(10_000), budgetSet(10_000, { warnPermille: 500, fxRates: { USD: 7_000_000 } })]);
  const budget = state.usage.budgets[ROOT];
  assert.equal(budget?.warnPermille, 500);
  assert.equal(budget?.warnedAt, 2);
  assert.equal(budget?.reachedAt, 3);
});

test('取消（cleared）：这个根任务从 budgets 里删掉，其余字段不读；已花的照常在 byRootTask；取消后再设，已花由全部花费重新折算（清掉的提醒标记不回来）', () => {
  const state = run([
    budgetSet(10_000), recorded({ cost: price(4_000, 'CNY') }),
    budgetSet(0, { cleared: true, currency: 'USD' }),
  ]);
  assert.deepEqual(state.usage.budgets, {});
  assert.deepEqual(state.usage.byRootTask[ROOT]?.cost, { CNY: 4_000 });
  const again = run([
    budgetSet(10_000), recorded({ cost: price(4_000, 'CNY') }), warned(4_000), budgetSet(0, { cleared: true }), budgetSet(5_000), recorded({ n: 2, cost: price(100, 'CNY') }),
  ]);
  assert.equal(again.usage.budgets[ROOT]?.limitMicros, 5_000);
  assert.equal(again.usage.budgets[ROOT]?.spentMicros.value, 4_100);
  assert.equal(again.usage.budgets[ROOT]?.warnedAt, undefined);
});

test('换币种：已花按新币种由全部花费重新折算，没汇率的币种记 noFxRate；提醒、到达标记清掉', () => {
  const state = run([
    budgetSet(10_000), recorded({ cost: price(4_000, 'CNY') }), recorded({ n: 2, cost: price(1_000_000, 'USD') }), warned(4_000),
    budgetSet(50_000_000, { currency: 'USD', fxRates: { CNY: 140_000 } }),
  ]);
  const budget = state.usage.budgets[ROOT];
  assert.equal(budget?.currency, 'USD');
  assert.equal(budget?.spentMicros.value, 1_000_000 + 560);
  assert.deepEqual(budget?.uncovered, { unpriced: 0, usageMissing: 0, noFxRate: {} });
  assert.equal(budget?.warnedAt, undefined);
  const missing = run([recorded({ cost: price(4_000, 'CNY') }), budgetSet(10_000, { currency: 'USD' })]);
  assert.equal(missing.usage.budgets[ROOT]?.spentMicros.value, 0);
  assert.deepEqual(missing.usage.budgets[ROOT]?.uncovered, { unpriced: 0, usageMissing: 0, noFxRate: { CNY: 4_000 } });
});

test('取消没有预算的根任务：什么都不变', () => {
  assert.deepEqual(run([budgetSet(0, { cleared: true })]).usage.budgets, {});
});


test('已花的依据是两条（Z-465）：最近一条计入的用量加最近一条改预算的事件；还没有用量时只有后者；值没变依据也换、since 不动', () => {
  const state = run([budgetSet(10_000_000), recorded({ n: 1, cost: price(1_000, 'CNY') }), budgetSet(10_000_000, { warnPermille: 500 })]);
  assert.deepEqual(state.usage.budgets[ROOT]?.spentMicros, { value: 1_000, since: state.usage.budgets[ROOT]?.spentMicros.since, basis: [2, 3] });
  const early = run([budgetSet(10_000_000)]);
  assert.deepEqual(early.usage.budgets[ROOT]?.spentMicros.basis, [1]);
  const unchanged = run([budgetSet(10_000_000), recorded({ n: 1, cost: null, costMissing: 'no_price' })]);
  assert.equal(unchanged.usage.budgets[ROOT]?.spentMicros.value, 0);
  assert.deepEqual(unchanged.usage.budgets[ROOT]?.spentMicros.basis, [1, 2]);
  assert.equal(unchanged.usage.budgets[ROOT]?.spentMicros.since, 1_000, '值没变，since 仍是第一次进入这个值的时间');
});
