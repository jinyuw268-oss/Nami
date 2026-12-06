// Usage status (03 § 11.5)UsageState: Only by usage.recorded- Let's see.I-04 Based on the inspection, push.support/usage.ts).
// Debit the unread price sheet: the cost has been calculated by the author of the event in the currency (in the currency of the transaction)cost.amountMicros... budget ()BudgetState Here usage-budget.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorldProjection } from '../src/world.js';
import { readWorldSnapshot } from '../src/snapshot.js';
import { A, B, ROOT, ROOT2, ASG, MODEL, callId, DAY1_START, DAY1_END, DAY2_START, price, recorded, budgetSet, run, type Step } from './support/usage.js';

test('初始状态：六块都是空的，tests 是零值，last 的值 0 表示还没有用量', () => {
  const { usage } = createWorldProjection().initial();
  assert.deepEqual(usage.byRootTask, {});
  assert.deepEqual(usage.byAgent, {});
  assert.deepEqual(usage.byRootTaskAgent, {});
  assert.deepEqual(usage.budgets, {});
  assert.deepEqual(usage.byPlugin, {});
  assert.deepEqual(usage.tests, {
    calls: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 }, cost: {}, unpriced: 0, usageMissing: 0,
    last: { value: 0, since: 0, basis: [] },
  });
});

test('usage.recorded：按根任务、Agent（全部历史）、根任务内按 Agent 三处累计次数、token、按币种的费用；last 的依据是最近一条', () => {
  const state = run([recorded({ n: 1 }), recorded({ n: 2, cost: price(2_500), input: 50, output: 10 })]);
  const totals = state.usage.byRootTask[ROOT];
  assert.ok(totals);
  assert.equal(totals.calls, 2);
  assert.deepEqual(totals.tokens, { input: 150, output: 30, cacheRead: 20, cacheWrite: 10, reasoning: 4 });
  assert.deepEqual(totals.cost, { USD: 3_500 });
  assert.equal(totals.unpriced, 0);
  assert.equal(totals.usageMissing, 0);
  assert.deepEqual(totals.last, { value: 2, since: 2_000, basis: [2] });
  assert.deepEqual(state.usage.byAgent[A], totals);
  assert.deepEqual(state.usage.byRootTaskAgent[ROOT]?.[A], totals);
});

test('不同的 Agent、不同的根任务分开记；一个 Agent 跨根任务的合计在 byAgent', () => {
  const state = run([
    recorded({ n: 1 }),
    recorded({ n: 2, agentId: B }, { scope: { rootTaskId: ROOT, agentId: B } }),
    recorded({ n: 3 }, { scope: { rootTaskId: ROOT2, agentId: A } }),
  ]);
  assert.equal(state.usage.byRootTask[ROOT]?.calls, 2);
  assert.equal(state.usage.byRootTask[ROOT2]?.calls, 1);
  assert.equal(state.usage.byAgent[A]?.calls, 2);
  assert.equal(state.usage.byAgent[B]?.calls, 1);
  assert.equal(state.usage.byRootTaskAgent[ROOT]?.[B]?.calls, 1);
  assert.equal(state.usage.byRootTaskAgent[ROOT2]?.[A]?.calls, 1);
});

test('不同币种分别累计，不折算', () => {
  const state = run([recorded({ n: 1, cost: price(1_000, 'USD') }), recorded({ n: 2, cost: price(7_000, 'CNY') })]);
  assert.deepEqual(state.usage.byRootTask[ROOT]?.cost, { USD: 1_000, CNY: 7_000 });
});

test('没有价格记 unpriced，服务商没给用量记 usageMissing，两者不重叠，次数照样加', () => {
  const state = run([
    recorded({ n: 1, cost: null, costMissing: 'no_price' }),
    recorded({ n: 2, cost: null, costMissing: 'usage_missing', quality: 'missing' }),
    recorded({ n: 3, cost: null, quality: 'missing' }),
  ]);
  const totals = state.usage.byRootTask[ROOT];
  assert.equal(totals?.calls, 3);
  assert.equal(totals?.unpriced, 1);
  assert.equal(totals?.usageMissing, 2);
  assert.deepEqual(totals?.cost, {});
});

test('连接测试（purpose=test）只进 tests，不进任何任务和 Agent', () => {
  const state = run([recorded({ purpose: 'test', agentId: null }, { scope: {} })]);
  assert.equal(state.usage.tests.calls, 1);
  assert.deepEqual(state.usage.tests.cost, { USD: 1_000 });
  assert.deepEqual(state.usage.byRootTask, {});
  assert.deepEqual(state.usage.byAgent, {});
});

test('以插件名义的调用（actor.kind=plugin）进 byPlugin：合计与按 UTC 日期，23:59:59.999 和次日 0 点分开', () => {
  const plugin = { kind: 'plugin', pluginId: 'ext.helper' } as const;
  const state = run([
    recorded({ n: 1, agentId: null }, { scope: {}, actor: plugin, ts: DAY1_START }),
    recorded({ n: 2, agentId: null, cost: price(500) }, { scope: {}, actor: plugin, ts: DAY1_END }),
    recorded({ n: 3, agentId: null, cost: price(300) }, { scope: {}, actor: plugin, ts: DAY2_START }),
  ]);
  const entry = state.usage.byPlugin['ext.helper'];
  assert.ok(entry);
  assert.equal(entry.total.calls, 3);
  assert.deepEqual(entry.total.cost, { USD: 1_800 });
  assert.deepEqual(Object.keys(entry.byUtcDay), ['2024-11-12', '2024-11-13']);
  assert.deepEqual(entry.byUtcDay['2024-11-12']?.cost, { USD: 1_500 });
  assert.deepEqual(entry.byUtcDay['2024-11-13']?.cost, { USD: 300 });
  assert.deepEqual(state.usage.byRootTask, {});
  assert.deepEqual(state.usage.byAgent, {});
});

test('日期按公历算：闰日、年末、世纪年', () => {
  const plugin = { kind: 'plugin', pluginId: 'ext.helper' } as const;
  // 2024-02-29T00: 00Z,2024-12-31T23:59:59.999Z,2100-02-28T00: 00Z,2100-03-01T00: 00Z (2100, not a year), 2000-02-29T00: 00Z (in 2000 is the year)
  const days = [1_709_164_800_000, 1_735_689_599_999, 4_107_456_000_000, 4_107_542_400_000, 951_782_400_000];
  const state = run(days.map((ts, i): Step => recorded({ n: i + 1, agentId: null }, { scope: {}, actor: plugin, ts })));
  // Event serial number starts at one, time is not the same or the same: extrapolation is based on each event's own ts Days
  assert.deepEqual(Object.keys(state.usage.byPlugin['ext.helper']?.byUtcDay ?? {}).sort(), ['2000-02-29', '2024-02-29', '2024-12-31', '2100-02-28', '2100-03-01']);
});

test('根任务从事件 scope 取；scope 没有就从委派取，再没有就只进 Agent', () => {
  const state = run([
    ['task.created', { taskId: ROOT, parentId: null, title: 't', request: 'r', workspace: '/w', team: { source: 'none' }, start: 'solo', leadAgentId: A, maxParallel: 1 }],
    ['assignment.created', { assignmentId: ASG, taskId: ROOT, assigneeAgentId: A, requester: { kind: 'user' }, purpose: 'work', attempt: 1, provider: 'builtin', reason: 'initial', modelRef: MODEL, layers: [] }],
    recorded({ n: 1 }, { scope: { assignmentId: ASG, agentId: A } }),
    recorded({ n: 2 }, { scope: { agentId: A } }),
  ]);
  assert.equal(state.usage.byRootTask[ROOT]?.calls, 1);
  assert.equal(state.usage.byAgent[A]?.calls, 2);
});

test('推算版本里有 usage；快照核对认得这个领域，tests 不是对象就不合格', () => {
  assert.match(createWorldProjection().projectionVersion, /usage@3/);
  const state = run([recorded(), budgetSet(10_000)]);
  const snapshot = { atSeq: state.headSeq, projectionVersion: state.projectionVersion, state };
  assert.equal(readWorldSnapshot(snapshot).ok, true);
  assert.equal(readWorldSnapshot({ ...snapshot, state: { ...state, usage: { ...state.usage, tests: 'x' } } }).ok, false);
});


test('数据格式不对（usage.recorded 没有 tokens、cost）：当零用量、没价格，推算照样推完（格式是 I-02 的事，I-04 要能推完整份记录）', () => {
  const state = run([['usage.recorded', { callId: callId(1) }, { scope: { rootTaskId: ROOT, agentId: A } }]]);
  const totals = state.usage.byRootTask[ROOT];
  assert.equal(totals?.calls, 1);
  assert.deepEqual(totals?.tokens, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 });
  assert.equal(totals?.unpriced, 1);
  assert.equal(state.headSeq, 1);
  const partial = run([['usage.recorded', { callId: callId(1), tokens: { input: 5 }, cost: { currency: 'USD' } }, { scope: { rootTaskId: ROOT } }]]);
  assert.equal(partial.usage.byRootTask[ROOT]?.tokens.input, 5);
  assert.deepEqual(partial.usage.byRootTask[ROOT]?.cost, {});
  assert.equal(partial.usage.byRootTask[ROOT]?.unpriced, 1);
});
