// Response check (05 Section 8.2 12.2): Cell phones are only budget "no ceiling".
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ActorRef, ApprovalRequest } from '@product/protocol';
import { checkAnswer } from '../src/pure/answer.js';
import { DEFAULT_SETTINGS } from '../src/state.js';

const BUDGET: ApprovalRequest = {
  approvalId: 'apr_00000000000000000000000001', kind: 'budget', rootTaskId: 'tsk_00000000000000000000000001', subject: { kind: 'budget' },
  action: { summary: '预算用完了', category: 'internal', target: { kind: 'none' }, items: [], facts: [] },
  consequence: { text: '任务已暂停', reversible: 'yes' }, rule: 'budget',
  options: { answers: ['raise_budget', 'unlimited_budget', 'keep_paused'], scopes: [], objects: [] },
  route: 'user', group: 'tsk_00000000000000000000000001 budget',
};
const PHONE: ActorRef = { kind: 'user', deviceId: 'dev_00000000000000000000000001' };

test('手机选预算“不设上限”：answer_not_allowed_for_device，原因 answer_kind', () => {
  assert.deepEqual(checkAnswer(BUDGET, { kind: 'budget', unlimited: true }, PHONE, DEFAULT_SETTINGS, []), { code: 'answer_not_allowed_for_device', reason: 'answer_kind' });
});

test('手机提高预算、电脑不设上限都可以', () => {
  assert.equal(checkAnswer(BUDGET, { kind: 'budget', raiseToMicros: 5_000_000 }, PHONE, DEFAULT_SETTINGS, []), undefined);
  assert.equal(checkAnswer(BUDGET, { kind: 'budget', unlimited: true }, { kind: 'user' }, DEFAULT_SETTINGS, []), undefined);
});

test('不是你本人、或回答不在选项里：invalid_answer', () => {
  assert.equal(checkAnswer(BUDGET, { kind: 'keep_paused' }, { kind: 'agent', agentId: 'agt_00000000000000000000000001' }, DEFAULT_SETTINGS, [])?.code, 'invalid_answer');
  assert.equal(checkAnswer(BUDGET, { kind: 'handover_done' }, PHONE, DEFAULT_SETTINGS, [])?.code, 'invalid_answer');
});
