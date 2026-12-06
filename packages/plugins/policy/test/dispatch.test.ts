// - I'm gonna go over the calculations before sending them.declaredEffect (04b Section 15; previewPlan Disaggregation of Programs and Versions When Not Found
// The fixed text for the model refers to the user writing "user" (05 Section 4.1, 12.1).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PolicyInput } from '@product/contracts';
import { RULE_CODE_LABELS, type AssignmentId, type SourceRef } from '@product/protocol';
import { input, PHONE, rig } from './rig.js';

const RUNTIME: SourceRef = { plugin: 'builtin.runtime', version: '0.0.0' };

test('派发前复核：模型自报的作用从推算里的调用状态取（tool.call_requested 带的 declaredEffect）', async () => {
  const r = rig();
  const pre = input('05 第 14 节第 14 条');
  assert.ok(pre.subject.kind === 'tool_call' && pre.subject.declaredEffect === undefined);
  const { toolCallId } = pre.subject;
  const assignmentId: AssignmentId = 'asg_00000000000000000000000014';
  await r.journal.appendAs(RUNTIME, [{
    type: 'tool.call_requested', provenance: 'observed', actor: { kind: 'agent', agentId: pre.agentId },
    scope: { agentId: pre.agentId, rootTaskId: pre.rootTaskId, assignmentId }, corr: toolCallId,
    data: {
      toolCallId, agentId: pre.agentId, modelCallId: 'mdl_00000000000000000000000014', tool: pre.subject.tool, category: pre.subject.baseCategory,
      args: {}, summary: pre.subject.facts.summary, batchIndex: 0, batchSize: 1, readOnly: false, facts: pre.subject.facts, argsHash: pre.subject.argsHash,
      declaredEffect: 'send',
    },
  }]);
  await r.engine.judge(pre);
  const seen: PolicyInput[] = [];
  const judge = r.engine.judge.bind(r.engine);
  r.engine.judge = (i) => { seen.push(i); return judge(i); };
  const signals = input('05 第 14 节第 15 条').subject;
  assert.ok(signals.kind === 'dispatch');
  await r.engine.recheck(toolCallId, signals.signals);
  const dispatch = seen[0]?.subject;
  assert.ok(dispatch?.kind === 'dispatch');
  assert.equal(dispatch.call.declaredEffect, 'send');
});

test('previewPlan 找不到：没有这个方案 details.missing 为 plan，方案在、版本不对为 revision', () => {
  const missing = (plan: Parameters<typeof rig>[0]): unknown => {
    try {
      rig(plan).engine.previewPlan('pln_00000000000000000000000001', 3);
    } catch (error) {
      assert.ok(error instanceof Error && error.name === 'PolicyError');
      assert.equal(Reflect.get(error, 'code'), 'policy.unknown_call');
      return Reflect.get(Object(Reflect.get(error, 'details')), 'missing');
    }
    assert.fail('应当抛 policy.unknown_call');
  };
  assert.equal(missing({}), 'plan');
  assert.equal(missing({ plan: () => ({ missing: 'plan' }) }), 'plan');
  assert.equal(missing({ plan: () => ({ missing: 'revision' }) }), 'revision');
});

test('给模型的固定文字：交给本人完成写“交给用户本人完成：规则名”，结果写“用户已在电脑上亲手完成”“用户不做这一步”', async () => {
  const r = rig();
  const judged = await r.engine.judge(input('05 第 14 节第 12 条'));
  assert.equal(judged.verdict.decision, 'handover');
  assert.equal(judged.verdict.agentText, `交给用户本人完成：${RULE_CODE_LABELS[judged.verdict.rule]}`);
  assert.ok(judged.approvalId !== undefined && judged.outcome !== undefined);
  await r.engine.queue.answer(judged.approvalId, { kind: 'handover_done' }, PHONE);
  assert.equal((await judged.outcome).agentText, '用户已在电脑上亲手完成');
  const other = rig();
  const again = await other.engine.judge(input('05 第 14 节第 12 条'));
  assert.ok(again.approvalId !== undefined && again.outcome !== undefined);
  await other.engine.queue.answer(again.approvalId, { kind: 'handover_declined' }, PHONE);
  assert.equal((await again.outcome).agentText, '用户不做这一步');
});
