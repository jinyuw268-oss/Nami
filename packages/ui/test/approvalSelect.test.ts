import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ApprovalRequest } from '@product/protocol';
import type { ApprovalState } from '@product/projection';
import { createWorldProjection } from '@product/projection';
import { agentNameOf, groupApprovals, isWorldState, openApprovals } from '../src/store/select/approvals.js';
import { toyProjection } from './support/toyWorld.js';

const APR = (n: number): ApprovalRequest['approvalId'] => `apr_${String(n).padStart(26, '0')}`;

function request(n: number, group: string): ApprovalRequest {
  return {
    approvalId: APR(n), kind: 'action', subject: { kind: 'tool_call', stage: 'pre' },
    action: { summary: `动作 ${n}`, category: 'fs_outside', target: { kind: 'none' }, items: [], facts: [] },
    consequence: { text: '后果', reversible: 'unknown' }, rule: 'C-40.3',
    options: { answers: ['approve', 'deny'], scopes: ['once'], objects: [] }, route: 'user', group,
  };
}

function approval(n: number, group: string, status: ApprovalState['status']['value'], seq: number): ApprovalState {
  return { approvalId: APR(n), request: request(n, group), requestedSeq: seq, requestedAt: seq * 1000, status: { value: status, since: seq, basis: [seq] } };
}

test('[E-01] 只留还开着的请求（代审中、等你），按请求先后排', () => {
  const world = { ...createWorldProjection().initial(), approvals: {
    a: approval(3, 'g', 'pending', 30), b: approval(1, 'g', 'reviewing', 10), c: approval(2, 'h', 'aborted', 20), d: approval(4, 'h', 'approved', 40),
  } };
  assert.deepEqual(openApprovals(world).map((s) => s.requestedSeq), [10, 30]);
});

test('[E-01] 同组合成一张，组按最早一条的先后排；组内保持先后', () => {
  const groups = groupApprovals([approval(1, 'x', 'pending', 10), approval(2, 'y', 'pending', 20), approval(3, 'x', 'pending', 30)]);
  assert.deepEqual(groups.map((g) => [g.group, g.items.map((i) => i.requestedSeq)]), [['x', [10, 30]], ['y', [20]]]);
});

test('[E-01] 认真实世界：有 approvals 和 agents 这两块；玩具世界不是', () => {
  assert.equal(isWorldState(createWorldProjection().initial()), true);
  assert.equal(isWorldState(toyProjection.initial()), false);
  assert.equal(agentNameOf(createWorldProjection().initial(), undefined), undefined);
  assert.equal(agentNameOf(createWorldProjection().initial(), 'agt_0123456789ABCDEFGHJKMNPQRS'), undefined);
});
