import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentId, PlanItem } from '@product/protocol';
import { leadMarks } from '../src/store/select/leadMarks.js';
import type { PlanFact } from '../src/store/select/planCard.js';

// Section 6.1: Cards are marked only by amendments in force by the supervisor.r It was that time.plan.confirmed Revision number of the article.

const AGENT = 'agt_0123456789ABCDEFGHJKMNPQRS' as AgentId;
const NEXT = 'agt_22222222222222222222222222' as AgentId;

function item(itemId: string, title: string, dependsOn: string[] = []): PlanItem {
  return {
    itemId, title, brief: title, assignee: { kind: 'existing', agentId: AGENT }, layers: ['fs'], dependsOn,
    expectedOutputs: [{ key: 'out', name: title, kind: 'file', origin: 'new', required: true }], provider: 'builtin',
  };
}

const page = item('page', '写页面');
const docs = item('docs', '写说明', ['page']);
const check = item('check', '写检查', ['page']);
const pageMoved = { ...page, assignee: { kind: 'existing' as const, agentId: NEXT } };

const facts: PlanFact[] = [
  { type: 'plan.proposed', ts: 1, revision: 1, items: [page, docs] },
  { type: 'plan.confirmed', ts: 2, revision: 1, by: 'user' },
  {
    type: 'plan.revised', ts: 3, revision: 2, items: [pageMoved, check], reason: { modelText: '换人', truncated: false },
    changes: [
      { op: 'remove', itemId: 'docs' },
      { op: 'add', item: check },
      { op: 'update', itemId: 'page', set: { assignee: pageMoved.assignee } },
    ],
  },
  { type: 'plan.confirmed', ts: 4, revision: 2, by: 'lead' },
];

test('[P2-13] 主管修订：加上的、删掉还没开工的、改了负责人的各标一次', () => {
  const marks = leadMarks(facts);
  assert.deepEqual(marks.map((mark) => [mark.itemId, mark.kind, mark.revision]), [
    ['page', 'changed', 2],
    ['check', 'added', 2],
    ['docs', 'removed', 2],
  ]);
  assert.equal(marks.find((mark) => mark.itemId === 'docs')?.column, 1);
  assert.deepEqual(marks[0]?.reason, { modelText: '换人', truncated: false });
});

test('[P2-13] 你自己改的不标主管中途；改说明不算改了', () => {
  const userEdit: PlanFact[] = [
    { type: 'plan.proposed', ts: 1, revision: 1, items: [page] },
    { type: 'plan.revised', ts: 2, revision: 2, items: [{ ...page, brief: '改说明' }], changes: [{ op: 'update', itemId: 'page', set: { brief: '改说明' } }] },
    { type: 'plan.confirmed', ts: 3, revision: 2, by: 'user' },
  ];
  assert.deepEqual(leadMarks(userEdit), []);
});
