// Model review (05 Section 11 8.3): 60 seconds before conclusion, time out, error or failure; three consecutive stops, 20 cumulative returns; waiting.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ApprovalResolvedData, EventEnvelope } from '@product/protocol';
import type { PolicyInput, Reviewer } from '@product/contracts';
import { DAY, DESKTOP, events, input, rig, type Rig } from './rig.js';

type Verdict = Awaited<ReturnType<Reviewer['review']>>;
type Seen = Parameters<Reviewer['review']>;

/** (a) Conclusions by script;'hang' I'm not going back.,'throw' Error.*/
function scripted(script: (Verdict['decision'] | 'hang' | 'throw')[]): Reviewer & { seen: Seen[] } {
  const seen: Seen[] = [];
  return {
    id: 'fake-reviewer', seen,
    review(req, signal) {
      seen.push([req, signal]);
      const next = script.shift() ?? 'hang';
      if (next === 'hang') return new Promise(() => undefined);
      if (next === 'throw') return Promise.reject(new Error('代审挂了'));
      return Promise.resolve({ decision: next, rationale: `理由：${next}` });
    },
  };
}

const SITE = '05 第 14 节第 14 条';
let serial = 0;

function fresh(): PolicyInput {
  const base = input(SITE);
  if (base.subject.kind !== 'tool_call') throw new Error('用例应是工具调用');
  serial += 1;
  return { ...base, subject: { ...base.subject, toolCallId: `tcl_${String(serial).padStart(26, '0')}` } };
}

async function enabled(reviewer: Reviewer): Promise<Rig> {
  const r = rig({ reviewer });
  await r.engine.admin.updateSettings({ reviewer: { enabled: true } }, DESKTOP);
  return r;
}

const ofType = (all: EventEnvelope[], type: string): EventEnvelope[] => all.filter((e) => e.type === type);
const resolvedData = async (r: Rig): Promise<ApprovalResolvedData[]> => ofType(await events(r.journal), 'approval.resolved').map((e) => e.data as ApprovalResolvedData);

test('代审开着、请求可审：请求交代审；代审批准只给“只这一次”，理由记成模型写的文字', async () => {
  const r = await enabled(scripted(['approve']));
  const judged = await r.engine.judge(fresh());
  const outcome = await judged.outcome;
  assert.equal(outcome?.decision, 'approved');
  assert.equal(outcome?.scope, 'once');
  const [requested] = ofType(await events(r.journal), 'approval.requested');
  assert.equal((requested?.data as { route: string }).route, 'reviewer');
  assert.deepEqual(await resolvedData(r), [{
    approvalId: judged.approvalId, decision: 'approved', by: 'reviewer', scope: 'once',
    reviewer: { id: 'fake-reviewer', rationale: { modelText: '理由：approve' } },
  }]);
});

test('代审没开、或请求不可审（权限申请）：请求直接给你', async () => {
  const off = rig({ reviewer: scripted(['approve']) });
  await off.engine.judge(fresh());
  const on = await enabled(scripted(['approve']));
  await on.engine.judge(input('05 第 14 节第 41 条'));
  for (const r of [off, on]) {
    const [requested] = ofType(await events(r.journal), 'approval.requested');
    assert.equal((requested?.data as { route: string }).route, 'user');
  }
});

test('代审只看系统事实：请求里没有 reason、external，recent 只有类别、规则、结果', async () => {
  const reviewer = scripted(['approve', 'approve']);
  const r = await enabled(reviewer);
  await (await r.engine.judge(fresh())).outcome;
  await (await r.engine.judge(fresh())).outcome;
  const [req] = reviewer.seen[1] ?? [];
  assert.ok(req !== undefined);
  assert.equal('reason' in req.request || 'external' in req.request, false);
  assert.ok(req.recent.length > 0);
  for (const item of req.recent) assert.deepEqual(Object.keys(item).sort(), ['category', 'decision', 'rule']);
});

test('60 秒没结论：按不执行，reviewer.failed 为 timeout，没有理由；代审收到中止信号', async () => {
  const reviewer = scripted(['hang']);
  const r = await enabled(reviewer);
  const judged = await r.engine.judge(fresh());
  await r.clock.advance(59_999);
  assert.equal(r.engine.queue.list()[0]?.status.value, 'reviewing');
  await r.clock.advance(1);
  const outcome = await judged.outcome;
  assert.equal(outcome?.decision, 'denied');
  assert.equal(outcome?.agentText, '代审没有结论，这一步没有执行');
  assert.deepEqual(await resolvedData(r), [{ approvalId: judged.approvalId, decision: 'denied', by: 'reviewer', reviewer: { id: 'fake-reviewer', failed: 'timeout' } }]);
  assert.equal(reviewer.seen[0]?.[1].aborted, true);
});

test('代审出错：按不执行，reviewer.failed 为 error', async () => {
  const r = await enabled(scripted(['throw']));
  const judged = await r.engine.judge(fresh());
  assert.equal((await judged.outcome)?.decision, 'denied');
  assert.equal((await resolvedData(r))[0]?.reviewer?.failed, 'error');
});

test('代审交回你：写 approval.escalated（escalate），之后一直等你，等的时间仍从请求时算', async () => {
  const r = await enabled(scripted(['escalate']));
  const judged = await r.engine.judge(fresh());
  await r.clock.advance(0);
  const [escalated] = ofType(await events(r.journal), 'approval.escalated');
  assert.deepEqual(escalated?.data, { approvalId: judged.approvalId, reason: 'escalate' });
  const [requested] = ofType(await events(r.journal), 'approval.requested');
  await r.clock.advance(10 * DAY);
  const [waiting] = r.engine.queue.list();
  assert.equal(waiting?.status.value, 'pending');
  assert.equal(waiting?.requestedAt, requested?.ts);
  assert.equal((await resolvedData(r)).length, 0);
});

test('审的过程中你先回答：你的回答生效，代审后到的结论不再写', async () => {
  let release = (_: Verdict): void => undefined;
  const reviewer: Reviewer = { id: 'slow', review: () => new Promise<Verdict>((resolve) => { release = resolve; }) };
  const r = await enabled(reviewer);
  const judged = await r.engine.judge(fresh());
  assert.ok(judged.approvalId !== undefined);
  await r.engine.queue.answer(judged.approvalId, { kind: 'deny' }, DESKTOP);
  release({ decision: 'approve', rationale: '晚了' });
  await r.clock.advance(60_000);
  assert.deepEqual((await resolvedData(r)).map((d) => d.by), ['user']);
});

test('同一根任务连续被拦到第 3 次：这一次不写拒绝，交回你（repeated_blocks）；代审批准一次连续数从零算', async () => {
  const r = await enabled(scripted(['deny', 'deny', 'approve', 'deny', 'hang', 'throw', 'deny']));
  const reasons: string[] = [];
  for (let i = 0; i < 7; i += 1) {
    const judged = await r.engine.judge(fresh());
    if (i === 4) await r.clock.advance(60_000);
    await r.clock.advance(0);
    const outcome = r.engine.queue.list().some((a) => a.approvalId === judged.approvalId) ? 'escalated' : (await judged.outcome)?.decision;
    reasons.push(outcome ?? '-');
  }
  assert.deepEqual(reasons, ['denied', 'denied', 'approved', 'denied', 'denied', 'escalated', 'denied']);
  const escalated = ofType(await events(r.journal), 'approval.escalated').map((e) => (e.data as { reason: string }).reason);
  assert.deepEqual(escalated, ['repeated_blocks']);
});

test('同一根任务累计被拦到第 20 次：交回你；之后累计从零算', async () => {
  const script: ('approve' | 'deny')[] = [];
  for (let i = 0; i < 30; i += 1) script.push('deny', 'approve');
  const r = await enabled(scripted(script));
  const escalatedAt: number[] = [];
  for (let block = 1; block <= 30; block += 1) {
    const denied = await r.engine.judge(fresh());
    await r.clock.advance(0);
    if (r.engine.queue.list().some((a) => a.approvalId === denied.approvalId)) escalatedAt.push(block);
    await (await r.engine.judge(fresh())).outcome;
  }
  assert.deepEqual(escalatedAt, [20]);
});
