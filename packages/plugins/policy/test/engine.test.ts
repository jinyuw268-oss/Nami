// Engine: Issued the incident, no time limit for clearance, only once the answer is valid, mobile phone checked by the sponsor.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PolicySettings } from '@product/protocol';
import type { PolicyInput } from '@product/contracts';
import { PolicyError } from '../src/index.js';
import { asked, DAY, DESKTOP, events, input, PHONE, rig } from './rig.js';

const rejectsWith = (work: Promise<unknown>, code: string, details?: Record<string, unknown>): Promise<void> => assert.rejects(work, (error: unknown) => {
  assert.ok(error instanceof PolicyError);
  assert.equal(error.code, code);
  if (details !== undefined) assert.deepEqual(error.details, details);
  return true;
});

const HARDENED: Partial<PolicySettings> = { hardening: { fullAccessExpiry: false, phoneLowRiskOnly: true } };

test('要问时同批写 policy.decided 和 approval.requested，请求不带期限', async () => {
  const r = rig();
  await asked(r, '05 第 14 节第 14 条');
  const [decided, requested] = await events(r.journal);
  assert.equal(decided?.type, 'policy.decided');
  assert.equal(requested?.type, 'approval.requested');
  assert.equal(typeof requested?.data === 'object' && requested.data !== null && 'deadline' in requested.data, false);
});

test('审批没有期限：等十天仍在队列里，你回答后才结束', async () => {
  const r = rig();
  const { approvalId, outcome } = await asked(r, '05 第 14 节第 14 条');
  await r.clock.advance(10 * DAY);
  const [waiting] = r.engine.queue.list();
  assert.equal(waiting?.approvalId, approvalId);
  assert.equal(waiting?.status.value, 'pending');
  assert.equal(r.clock.pending(), 0);
  await r.engine.queue.answer(approvalId, { kind: 'approve', scope: 'once' }, DESKTOP);
  assert.equal((await outcome as { decision: string }).decision, 'approved');
  assert.equal(r.engine.queue.list().length, 0);
});

test('手机选“以后都”：批准生效，授权对整个团队，发起者带设备', async () => {
  const r = rig();
  const { approvalId } = await asked(r, '05 第 14 节第 14 条');
  await r.engine.queue.answer(approvalId, { kind: 'approve', scope: 'always' }, PHONE);
  const written = await events(r.journal);
  const grant = written.find((e) => e.type === 'grant.created');
  const resolved = written.find((e) => e.type === 'approval.resolved');
  assert.deepEqual(grant?.actor, PHONE);
  assert.equal((grant?.data as { appliesTo: unknown }).appliesTo, 'team');
  assert.equal((resolved?.data as { scope: unknown }).scope, 'always');
});

test('手机点“我已完成”：交给你的请求按完成结束', async () => {
  const r = rig();
  const { approvalId, outcome } = await asked(r, '05 第 14 节第 12 条');
  await r.engine.queue.answer(approvalId, { kind: 'handover_done' }, PHONE);
  assert.equal((await outcome as { decision: string }).decision, 'done');
});

test('手机能切到只看不动和默认档', async () => {
  const r = rig();
  await r.engine.admin.setMode('read_only', PHONE);
  await r.engine.admin.setMode('workspace_auto', PHONE);
  const changes = (await events(r.journal)).filter((e) => e.type === 'policy.mode_changed');
  assert.deepEqual(changes.map((e) => e.data), [{ from: 'workspace_auto', to: 'read_only' }, { from: 'read_only', to: 'workspace_auto' }]);
  assert.deepEqual(changes.map((e) => e.actor), [PHONE, PHONE]);
});

test('手机打开完全放开：直接拒绝，不写事件（Z-332）', async () => {
  const r = rig();
  await rejectsWith(r.engine.admin.setMode('full_access', PHONE), 'insufficient_scope', { reason: 'value', field: 'mode' });
  assert.equal(r.journal.head(), 0);
  await r.engine.admin.setMode('full_access', DESKTOP);
  assert.equal(r.journal.head(), 1);
});

test('H2 开着：高风险的类别手机上不能批，电脑能；关着时手机能批', async () => {
  const r = rig();
  await r.engine.admin.updateSettings(HARDENED, DESKTOP);
  const first = await asked(r, '05 第 14 节第 9 条');
  await rejectsWith(r.engine.queue.answer(first.approvalId, { kind: 'approve', scope: 'once' }, PHONE), 'answer_not_allowed_for_device', { reason: 'hardening' });
  await r.engine.queue.answer(first.approvalId, { kind: 'approve', scope: 'once' }, DESKTOP);
  const plain = rig();
  const second = await asked(plain, '05 第 14 节第 9 条');
  await plain.engine.queue.answer(second.approvalId, { kind: 'approve', scope: 'once' }, PHONE);
  assert.equal(plain.engine.queue.list().length, 0);
});

test('回答只生效一次：同时两个回答，后到的拿到 already_resolved 和先到者的设备', async () => {
  const r = rig();
  const { approvalId } = await asked(r, '05 第 14 节第 14 条');
  const results = await Promise.allSettled([
    r.engine.queue.answer(approvalId, { kind: 'deny' }, PHONE),
    r.engine.queue.answer(approvalId, { kind: 'approve', scope: 'once' }, DESKTOP),
  ]);
  assert.equal(results[0]?.status, 'fulfilled');
  const late = results[1];
  assert.ok(late?.status === 'rejected' && late.reason instanceof PolicyError);
  assert.equal(late.reason.code, 'approval.already_resolved');
  assert.equal((late.reason.details?.['resolution'] as { deviceId?: string }).deviceId, PHONE.kind === 'user' ? PHONE.deviceId : undefined);
  assert.equal((await events(r.journal)).filter((e) => e.type === 'approval.resolved').length, 1);
});

test('作废：按调用作废，等的一方拿到 aborted', async () => {
  const r = rig();
  const { approvalId, outcome } = await asked(r, '05 第 14 节第 14 条');
  const ids = await r.engine.queue.abort({ toolCallId: 'tcl_00000000000000000000001401' }, 'stopped');
  assert.deepEqual(ids, [approvalId]);
  assert.equal((await outcome as { decision: string }).decision, 'aborted');
  assert.deepEqual(await r.engine.queue.abort({}, 'stopped'), []);
});

test('“只这一次”的批准用掉一次：重跑放行，再重跑又要问', async () => {
  const r = rig();
  const first = input('05 第 14 节第 14 条');
  const { subject } = first;
  const { approvalId } = await asked(r, '05 第 14 节第 14 条');
  await r.engine.queue.answer(approvalId, { kind: 'approve', scope: 'once' }, DESKTOP);
  assert.equal(subject.kind, 'tool_call');
  if (subject.kind !== 'tool_call') return;
  const retry = (n: string): PolicyInput => ({ ...first, subject: { ...subject, toolCallId: `tcl_0000000000000000000000140${n}`, retryOf: subject.toolCallId } });
  assert.equal((await r.engine.judge(retry('2'))).verdict.decision, 'allow');
  assert.equal((await r.engine.judge(retry('3'))).verdict.decision, 'ask');
});
