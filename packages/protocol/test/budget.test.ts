// Draft rules and regulations for the budget and the budget for the start of work (Section 8.5; Section 12; Section 3.3).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  approvalRequest, budgetClearedDraft, budgetInput, budgetSetDraft, coreEventCatalog, RULE_CODES, scheduleSpec, usageBudgetSetData,
  type ApprovalRequest, type BudgetInput, type EventDraft, type ScheduleSpec, type UsageBudgetSetData,
} from '../src/index.js';

const ROOT = 'tsk_01J0000000000000000000000R';
const USER = { kind: 'user', deviceId: 'dev_01J0000000000000000000000A' } as const;

function issues(draft: EventDraft, producer: string): string[] {
  const result = coreEventCatalog.checkDraft(draft, producer);
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

const BUDGET_REQUEST: ApprovalRequest = {
  approvalId: 'apr_01J0000000000000000000000A', kind: 'budget', rootTaskId: ROOT, subject: { kind: 'budget' },
  action: { summary: '预算到上限', category: 'internal', target: { kind: 'none' }, items: [], facts: [] },
  consequence: { text: '根任务保持暂停', reversible: 'yes' }, rule: 'budget',
  options: { answers: ['raise_budget', 'unlimited_budget', 'keep_paused'], scopes: [], objects: [] }, route: 'user', group: `${ROOT} budget`,
};

test('[I-02] RuleCode 有 29 个，第 29 个是 budget（05 第 4.1、8.5 节，Z-375）', () => {
  assert.equal(RULE_CODES.length, 29);
  assert.equal(RULE_CODES[28], 'budget');
});

test('[I-02] 预算请求的 rule 是 budget、类别是 internal；别的请求不用 budget（判定不会得出它）', () => {
  assert.equal(approvalRequest.check(BUDGET_REQUEST).ok, true);
  assert.equal(approvalRequest.check({ ...BUDGET_REQUEST, rule: 'C-44' }).ok, false);
  assert.equal(approvalRequest.check({ ...BUDGET_REQUEST, action: { ...BUDGET_REQUEST.action, category: 'unknown' } }).ok, false);
  assert.equal(approvalRequest.check({ ...BUDGET_REQUEST, kind: 'action', subject: { kind: 'tool_call', stage: 'pre' } }).ok, false);
});

test('[I-02] budgetSetDraft：补默认值（提醒线 800、汇率空），cleared 为 false；协作编排写进 task.created 那一批也放行', () => {
  const budget: BudgetInput = { limitMicros: 20_000_000, currency: 'CNY' };
  const draft = budgetSetDraft(ROOT, budget, USER);
  const data: UsageBudgetSetData = { rootTaskId: ROOT, limitMicros: 20_000_000, currency: 'CNY', warnPermille: 800, fxRates: {}, cleared: false };
  assert.deepEqual(draft, { type: 'usage.budget_set', provenance: 'observed', actor: USER, scope: {}, data });
  assert.deepEqual(budgetSetDraft(ROOT, { ...budget, warnPermille: 500, fxRates: { USD: 7_100_000 } }, USER).data, {
    ...data, warnPermille: 500, fxRates: { USD: 7_100_000 },
  });
  assert.deepEqual(issues(draft, 'models'), []);
  assert.deepEqual(issues(draft, 'orchestrator'), []);
  assert.deepEqual(issues(draft, 'runtime'), ['']);
  assert.equal(coreEventCatalog.checkDraft({ ...draft, type: 'usage.budget_reached' }, 'orchestrator').ok, false);
});

test('[I-02] budgetClearedDraft：取消写 cleared、limitMicros 为 0，币种、提醒线、汇率沿用原来那份；cleared 时上限不是 0 不合格', () => {
  const previous: UsageBudgetSetData = { rootTaskId: ROOT, limitMicros: 9_000_000, currency: 'USD', warnPermille: 600, fxRates: { CNY: 140_000 }, cleared: false };
  const draft = budgetClearedDraft(ROOT, previous, USER);
  assert.deepEqual(draft.data, { ...previous, limitMicros: 0, cleared: true });
  assert.deepEqual(issues(draft, 'models'), []);
  assert.deepEqual(issues({ ...draft, data: { ...draft.data, limitMicros: 1 } }, 'models'), ['data']);
});

test('[I-02] ScheduleSpec.budget 与 CreateRootTaskInput.budget 同形：BudgetInput 或 unlimited，可以不带（04b 第 12、14 节，Z-370、Z-392）', () => {
  const spec: ScheduleSpec = {
    name: '日报', request: '整理今日', templateId: 'tmp_01J0000000000000000000000T', workspace: 'work/daily', rule: { kind: 'daily', at: '09:30' },
    timeZone: 'Asia/Shanghai', missed: 'skip', enabled: true, budget: { limitMicros: 5_000_000, currency: 'CNY', warnPermille: 500, fxRates: { USD: 7_100_000 } },
  };
  assert.equal(scheduleSpec.check(spec).ok, true);
  assert.equal(scheduleSpec.check({ ...spec, budget: 'unlimited' }).ok, true);
  assert.equal(scheduleSpec.check({ ...spec, budget: { limitMicros: 5_000_000, currency: 'CNY' } }).ok, true);
  const { budget: _budget, ...noBudget } = spec;
  assert.equal(scheduleSpec.check(noBudget).ok, true);
  assert.equal(scheduleSpec.check({ ...spec, budget: { limitMicros: 5_000_000, currency: 'CNY', warnPermille: -1 } }).ok, false);
  assert.equal(scheduleSpec.check({ ...spec, budget: { limitMicros: 5_000_000, currency: 'CNY', cap: 1 } }).ok, false);
});

test('[I-02] warnPermille 是 0 至 1000 的整数：开工预算和 usage.budget_set 一样（03 第 12 节 Z-403，08 Z-405）', () => {
  const at = (warnPermille: number): [boolean, boolean] => [
    budgetInput.check({ limitMicros: 5_000_000, currency: 'CNY', warnPermille }).ok,
    usageBudgetSetData.check({ rootTaskId: ROOT, limitMicros: 5_000_000, currency: 'CNY', warnPermille, fxRates: {}, cleared: false }).ok,
  ];
  for (const ok of [0, 800, 1000]) assert.deepEqual(at(ok), [true, true], String(ok));
  for (const bad of [-1, 1001, 1.5]) assert.deepEqual(at(bad), [false, false], String(bad));
});
