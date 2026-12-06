import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ApprovalAnswer, ApprovalRequest } from '@product/protocol';
import type { ApprovalState } from '@product/projection';
import { answerApproval, readDraft, writeDraft } from '../src/app/ApprovalQueue.js';
import { started } from './support/storeHarness.js';

// 07 Section 3.3: Answer sent approval.resolve No optimistic updates; success is the loss of the options that were not submitted on the card.

const APR: ApprovalRequest['approvalId'] = 'apr_0123456789ABCDEFGHJKMNPQRS';
const MCP = 'mcp_0123456789ABCDEFGHJKMNPQRS';

function pending(): ApprovalState {
  const request: ApprovalRequest = {
    approvalId: APR, kind: 'action', subject: { kind: 'mcp_connect', serverId: MCP, configHash: 'a'.repeat(64) },
    action: { summary: '连接外部工具', category: 'mcp_connect', target: { kind: 'none' }, items: [], facts: [] },
    consequence: { text: '后果', reversible: 'unknown' }, rule: 'C-40.3',
    options: { answers: ['approve', 'deny'], scopes: ['once'], objects: [] }, route: 'user', group: 'g1',
  };
  return { approvalId: APR, request, requestedSeq: 5, requestedAt: 508_000, status: { value: 'pending', since: 6, basis: [6] } };
}

test('[E-01] 发回答：approval.resolve 带 approvalId 和回答；成功丢掉卡片上没提交的选择', async () => {
  const h = await started();
  const s = pending();
  writeDraft(h.store, APR, { scope: 'task', wider: true, note: '备注' });
  h.env.runFrame();
  assert.deepEqual(readDraft(h.store.getSnapshot().local, APR), { scope: 'task', wider: true, note: '备注' });
  const answer: ApprovalAnswer = { kind: 'deny', note: '备注' };
  const outcome = answerApproval(h.store, s, answer);
  assert.equal(h.client.sent[0]?.name, 'approval.resolve');
  assert.deepEqual(h.client.sent[0]?.params, { approvalId: APR, answer });
  h.client.sent[0]?.resolve({ commandId: h.client.sent[0].commandId ?? 'cmd_x', status: 'applied', seq: 2 });
  assert.equal((await outcome).ok, true);
  h.env.runFrame();
  assert.deepEqual(readDraft(h.store.getSnapshot().local, APR), { wider: false, note: '' });
});
