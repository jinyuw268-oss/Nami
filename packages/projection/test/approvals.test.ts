// Approval, authorization, slotting rules (05, section 13.1): on I-04 Based on the tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventEnvelope, EventType, JsonValue } from '@product/protocol';
import { createWorldProjection, type WorldState } from '../src/world.js';
import type { Projected } from '../src/projection.js';
import type { ApprovalState, GrantState } from '../src/rules/approvals.js';
import { event } from './support/events.js';

const ULID = '01ARYZ6S41TSV4RRFFQ69G5F';
const APR = `apr_${ULID}P1`;
const GRT = `grt_${ULID}G1`;

type Step = [EventType, JsonValue] | [EventType, JsonValue, Partial<EventEnvelope>];
function run(steps: readonly Step[]): Projected<WorldState> {
  const projection = createWorldProjection({ checkBasis: true });
  return steps.reduce((state, [type, data, extra], i): Projected<WorldState> => projection.apply(state, { ...event(i + 1, type, data), ...extra }), projection.initial());
}
function approvalOf(state: Projected<WorldState>): ApprovalState {
  const found = state.approvals[APR];
  assert.ok(found, '没有这个请求');
  return found;
}
function grantOf(state: Projected<WorldState>): GrantState {
  const found = state.grants[GRT];
  assert.ok(found, '没有这个授权');
  return found;
}

const requested = (route: 'user' | 'reviewer'): Step => ['approval.requested', { approvalId: APR, kind: 'action', subject: { kind: 'budget' }, route }];
const decided = (extra: Record<string, JsonValue>): Step => ['policy.decided', { category: 'cmd_run', decision: 'allow', ...extra }];

test('请求交给你是 pending、交代审是 reviewing；代审交回进 pending', () => {
  assert.equal(approvalOf(run([requested('user')])).status.value, 'pending');
  assert.equal(approvalOf(run([requested('reviewer')])).status.value, 'reviewing');
  const escalated = approvalOf(run([requested('reviewer'), ['approval.escalated', { approvalId: APR, reason: 'repeated_blocks' }]]));
  assert.equal(escalated.status.value, 'pending');
  assert.equal(escalated.requestedSeq, 1);
  assert.equal(escalated.requestedAt, 1_000, '请求时间取 approval.requested 的 ts（“已等”从这里算，Z-318）');
});

test('回答或作废后定下来，记下回答和序号，之后不再变', () => {
  const done = approvalOf(run([
    requested('user'), ['approval.resolved', { approvalId: APR, decision: 'aborted', by: 'system', abortReason: 'stopped' }],
    ['approval.resolved', { approvalId: APR, decision: 'approved', by: 'user' }], ['approval.escalated', { approvalId: APR, reason: 'escalate' }],
  ]));
  assert.equal(done.status.value, 'aborted');
  assert.deepEqual(done.status.basis, [2]);
  assert.equal(done.resolution?.seq, 2);
  assert.equal(done.resolution?.abortReason, 'stopped');
});

test('“只这一次”的批准被哪条 policy.decided 用掉', () => {
  const used = approvalOf(run([requested('user'), ['approval.resolved', { approvalId: APR, decision: 'approved', by: 'user' }], decided({ approvalId: APR })]));
  assert.equal(used.usedBy, 3);
});

test('授权：建立时 active，记下谁建的；被判定引用一次计一次；撤销后 revoked', () => {
  const created: Step = ['grant.created', { grantId: GRT, kind: 'site', scope: 'always', appliesTo: 'team', origin: { kind: 'settings' } }, { actor: { kind: 'user' } }];
  const state = run([created, decided({ grantId: GRT }), decided({ grantId: GRT }), ['grant.revoked', { grantId: GRT, reason: 'user' }]]);
  const grant = grantOf(state);
  assert.equal(grant.status.value, 'revoked');
  assert.equal(grant.uses, 2);
  assert.equal(grant.lastUsedSeq, 3);
  assert.equal(grant.createdSeq, 1);
  assert.deepEqual(grant.createdBy, { kind: 'user' });
});

test('档位初始为 workspace_auto，由 policy.mode_changed 推出', () => {
  assert.equal(run([]).mode.value, 'workspace_auto');
  const mode = run([['policy.mode_changed', { from: 'workspace_auto', to: 'read_only' }]]).mode;
  assert.equal(mode.value, 'read_only');
  assert.deepEqual(mode.basis, [1]);
});
