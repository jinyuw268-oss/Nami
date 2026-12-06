// Reviewer Contract (11 Section 4.4; acceptance 2-19): Runs in the same group as an example FakeReviewer above; passing policy Engine validation approval/denial is as recorded as your answer.
import assert from 'node:assert/strict';
import type { Reviewer } from '@product/contracts';
import type { ApprovalResolvedData, EventEnvelope } from '@product/protocol';
import { defineContract, FakeReviewer, type ContractEnv } from '@product/testkit';
import { DESKTOP, events, input, rig, type Rig } from './rig.js';

type Verdict = Awaited<ReturnType<Reviewer['review']>>;

const ofType = (all: EventEnvelope[], type: string): EventEnvelope[] => all.filter((e) => e.type === type);

async function enabled(reviewer: Reviewer): Promise<Rig> {
  const r = rig({ reviewer });
  await r.engine.admin.updateSettings({ reviewer: { enabled: true } }, DESKTOP);
  return r;
}

function makeFake(_env: ContractEnv): Promise<{ impl: Reviewer; close(): Promise<void> }> {
  // delayMs Not measured in contract (in FakeReviewer Single measurements covered; here's the conclusion, right now.policy Engine.FakeClock Alignment.
  const impl = new FakeReviewer({
    format: 1,
    answers: [
      { when: { summaryContains: '拒绝' }, decision: 'deny' },
      { when: { summaryContains: '交回' }, decision: 'escalate' },
      { when: {}, decision: 'approve' },
    ],
  }, { id: 'contract-fake-reviewer' });
  return Promise.resolve({ impl, close: async () => undefined });
}

export const reviewerContract = defineContract<Reviewer>({
  name: 'Reviewer',
  ids: ['E-12', '2-19', 'S-27'],
  cases: [
    {
      title: '代审批准：approval.resolved by=reviewer、scope=once，outcome 为 approved',
      async run(impl) {
        const r = await enabled(impl);
        const judged = await r.engine.judge(input('05 第 14 节第 14 条'));
        const outcome = await judged.outcome;
        assert.equal(outcome?.decision, 'approved');
        assert.equal(outcome?.scope, 'once');
        const resolved = ofType(await events(r.journal), 'approval.resolved').map((e) => e.data as ApprovalResolvedData);
        assert.equal(resolved.length, 1);
        assert.equal(resolved[0]?.by, 'reviewer');
        assert.equal(resolved[0]?.decision, 'approved');
        assert.equal(resolved[0]?.reviewer?.id, 'contract-fake-reviewer');
      },
    },
    {
      title: '代审拒绝：approval.resolved decision=denied，by=reviewer',
      async run() {
        const deny = new FakeReviewer({
          format: 1,
          answers: [{ when: {}, decision: 'deny' }],
        }, { id: 'contract-fake-reviewer' });
        const r = await enabled(deny);
        const judged = await r.engine.judge(input('05 第 14 节第 14 条'));
        const outcome = await judged.outcome;
        assert.equal(outcome?.decision, 'denied');
        const [resolved] = ofType(await events(r.journal), 'approval.resolved').map((e) => e.data as ApprovalResolvedData);
        assert.equal(resolved?.by, 'reviewer');
        assert.equal(resolved?.decision, 'denied');
      },
    },
    {
      title: 'FakeReviewer 本身：空 when 匹配任意，返回 escalate',
      async run(impl) {
        const got: Verdict = await impl.review({
          request: {
            approvalId: 'apr_01JD0000000000000000000099',
            kind: 'action',
            subject: { kind: 'tool_call', stage: 'pre' },
            action: {
              summary: '交回给你', category: 'fs_write', target: { kind: 'path', path: 'a', op: 'write' },
              items: [], facts: [],
            },
            consequence: { text: '改文件', reversible: 'yes' },
            rule: 'C-40.1',
            options: { answers: ['approve', 'deny'], scopes: ['once'], objects: [] },
            route: 'reviewer',
            group: 'g',
          },
          recent: [],
        }, new AbortController().signal);
        assert.equal(got.decision, 'escalate');
      },
    },
  ],
});

reviewerContract(makeFake, { label: 'FakeReviewer' });
