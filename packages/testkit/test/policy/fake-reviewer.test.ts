// FakeReviewer (11 Section 5.4): Press answers The first one to match the conclusion.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ApprovalRequest } from '@product/protocol';
import { FakeClock } from '../../src/core/fake-clock.js';
import { FakeReviewer, loadReviewerScript, type ReviewerScript } from '../../src/policy/fake-reviewer.js';

function request(over: Partial<ApprovalRequest['action']> = {}): Parameters<FakeReviewer['review']>[0] {
  return {
    request: {
      approvalId: 'apr_01JD0000000000000000000001',
      kind: 'action',
      subject: { kind: 'tool_call', stage: 'pre' },
      action: {
        summary: '写工作文件夹里的 notes.txt',
        category: 'fs_write',
        target: { kind: 'path', path: 'notes.txt', op: 'write' },
        items: [],
        facts: [],
        ...over,
      },
      consequence: { text: '会改文件', reversible: 'yes' },
      rule: 'C-40.1',
      options: { answers: ['approve', 'deny'], scopes: ['once', 'task', 'always'], objects: [] },
      route: 'reviewer',
      group: 'g',
    },
    recent: [{ category: 'fs_write', rule: 'C-40.1', decision: 'ask' }],
  };
}

const SCRIPT: ReviewerScript = {
  format: 1,
  answers: [
    { when: { category: 'net_direct' }, decision: 'deny' },
    { when: { summaryContains: 'notes.txt' }, decision: 'approve', delayMs: 50, scope: 'once' },
    { when: {}, decision: 'escalate' },
  ],
};

test('按顺序第一个匹配：category 优先于后面的 summaryContains', async () => {
  const reviewer = new FakeReviewer(SCRIPT);
  const denied = await reviewer.review(request({ category: 'net_direct', summary: 'notes.txt 也在摘要里' }), new AbortController().signal);
  assert.deepEqual(denied, { decision: 'deny', rationale: 'deny' });
});

test('summaryContains 匹配后批准；delayMs 用 FakeClock 推进才返回', async () => {
  const clock = new FakeClock();
  const reviewer = new FakeReviewer(SCRIPT, { clock });
  let settled: { decision: string } | undefined;
  const pending = reviewer.review(request(), new AbortController().signal).then((v) => { settled = v; });
  await clock.advance(49);
  assert.equal(settled, undefined);
  await clock.advance(1);
  await pending;
  assert.deepEqual(settled, { decision: 'approve', rationale: 'approve' });
});

test('空 when 匹配任意请求：前面都没中时 escalate', async () => {
  const reviewer = new FakeReviewer(SCRIPT);
  const got = await reviewer.review(request({ summary: '别的事', category: 'fs_read' }), new AbortController().signal);
  assert.equal(got.decision, 'escalate');
});

test('没有匹配时一直等到 signal 中止', async () => {
  const reviewer = new FakeReviewer({ format: 1, answers: [{ when: { category: 'payment' }, decision: 'deny' }] });
  const stop = new AbortController();
  const pending = reviewer.review(request(), stop.signal);
  stop.abort();
  await assert.rejects(pending, (err: unknown) => err === stop.signal.reason);
});

test('loadReviewerScript 认 format 与 answers', () => {
  const loaded = loadReviewerScript({
    format: 1,
    answers: [{ when: { summaryContains: 'x' }, decision: 'approve', delayMs: 0 }],
  });
  assert.equal(loaded.format, 1);
  assert.equal(loaded.answers[0]?.decision, 'approve');
});
