// Re-launch (01 Section 9.1, 05 Section 8.3): new engine is being pushed back from the execution record, authorization, setting and approval; pending approval is being completed as scrapped
// (by, abortReason Both.service_restart, cause Point service.started Not to be taken down; the engine of the approved events that others have recorded is also up to date.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { EventEnvelope } from '@product/protocol';
import { FakeClock, SeededIds } from '@product/testkit';
import { createPolicyEngine } from '../src/index.js';
import { asked, CASES, DESKTOP, events, input, PHONE, worldJournal, type WorldJournal } from './rig.js';

function engineOn(journal: WorldJournal, clock: FakeClock) {
  const view = CASES.get('05 第 14 节第 2 条')?.view;
  assert.ok(view);
  const { mode: _mode, ceiling, grants: _grants, onceApprovals: _once, settings: _settings, ...base } = view;
  return createPolicyEngine({ journal, ids: new SeededIds({ seed: 11, clock }), clock, base: () => base, agents: { ceiling: () => ceiling, lead: () => undefined } });
}

function shared() {
  const clock = new FakeClock();
  const journal = worldJournal(clock, 3);
  return { clock, journal, before: engineOn(journal, clock) };
}

test('重启后的新引擎从记录推回档位、授权、设置和还在等的审批', async () => {
  const { clock, journal, before } = shared();
  const first = await before.judge(input('05 第 14 节第 14 条'));
  assert.ok(first.approvalId !== undefined);
  await before.queue.answer(first.approvalId, { kind: 'approve', scope: 'always' }, DESKTOP);
  await before.admin.updateSettings({ hardening: { fullAccessExpiry: false, phoneLowRiskOnly: true } }, DESKTOP);
  const waiting = await before.judge(input('05 第 14 节第 9 条'));
  await before.admin.setMode('read_only', DESKTOP);

  const after = engineOn(journal, clock);
  await after.restore();
  assert.deepEqual(after.queue.list().map((a) => a.approvalId), [waiting.approvalId]);
  await after.admin.setMode('workspace_auto', DESKTOP);
  const changes = (await events(journal)).filter((e) => e.type === 'policy.mode_changed').map((e) => e.data);
  assert.deepEqual(changes.at(-1), { from: 'read_only', to: 'workspace_auto' });
  const again = await after.judge({ ...input('05 第 14 节第 14 条'), subject: { ...callSubject(), toolCallId: 'tcl_00000000000000000000001499' } });
  assert.deepEqual([again.verdict.decision, again.verdict.rule], ['allow', 'allow.list']);
});

function callSubject() {
  const { subject } = input('05 第 14 节第 14 条');
  assert.equal(subject.kind, 'tool_call');
  if (subject.kind !== 'tool_call') throw new Error('用例应是工具调用');
  return subject;
}

test('recover：还在等的审批按 service_restart 作废补写，cause 指向 service.started；写进去以后队列空了', async () => {
  const { clock, journal, before } = shared();
  const a = await before.judge(input('05 第 14 节第 14 条'));
  const b = await before.judge(input('05 第 14 节第 9 条'));
  const after = engineOn(journal, clock);
  await after.restore();
  const started = journal.head();
  const drafts = after.recover(started);
  assert.deepEqual(drafts.map((d) => [d.type, d.cause, d.data]), [a, b].map((j) => ['approval.resolved', started, {
    approvalId: j.approvalId, decision: 'aborted', by: 'service_restart', abortReason: 'service_restart',
  }]));
  await journal.append(drafts);
  await clock.advance(0);
  assert.deepEqual(after.queue.list(), []);
});

test('别人写进记录的审批事件引擎也跟上：作废后再回答拿到 already_resolved', async () => {
  const { journal, before } = shared();
  const { approvalId } = await asked({ engine: before, journal, clock: new FakeClock() }, '05 第 14 节第 14 条');
  await journal.append([{
    type: 'approval.resolved', provenance: 'observed', actor: { kind: 'system', module: 'policy' }, scope: {}, corr: approvalId,
    data: { approvalId, decision: 'aborted', by: 'service_restart', abortReason: 'service_restart' },
  }]);
  await new Promise((resolve) => setImmediate(resolve));
  await assert.rejects(before.queue.answer(approvalId, { kind: 'deny' }, DESKTOP), /已经处理过/);
  const seen: EventEnvelope[] = (await events(journal)).filter((e) => e.type === 'approval.resolved');
  assert.equal(seen.length, 1);
});

test('两个引擎实例同时回答同一条：写入前提检查只让先到的生效（8.2）', async () => {
  const { clock, journal, before } = shared();
  const judged = await before.judge(input('05 第 14 节第 14 条'));
  assert.ok(judged.approvalId !== undefined);
  const other = engineOn(journal, clock);
  await other.restore();
  const results = await Promise.allSettled([
    before.queue.answer(judged.approvalId, { kind: 'deny' }, PHONE),
    other.queue.answer(judged.approvalId, { kind: 'approve', scope: 'once' }, DESKTOP),
  ]);
  assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'rejected']);
  const [won] = (await events(journal)).filter((e) => e.type === 'approval.resolved');
  assert.ok(won !== undefined);
  const lost = results[1];
  assert.ok(lost?.status === 'rejected');
  assert.deepEqual({ code: lost.reason.code, resolution: lost.reason.details.resolution }, {
    code: 'approval.already_resolved',
    resolution: { decision: 'denied', by: 'user', deviceId: PHONE.kind === 'user' ? PHONE.deviceId : undefined, at: won.ts, seq: won.seq },
  });
});
