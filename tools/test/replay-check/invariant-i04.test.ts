// I-04 The rules of extrapolation are not the rules of record themselves: the rules of truth are over-recorded; the mutations are replaced by the rules of "forgot to write down the basis" and are reported from that point forward.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorldProjection } from '@product/projection';
import { reseal } from '../../replay-check/mutate.js';
import { loadRecord, type VerifyRecord } from '../../replay-check/record.js';
import { basisInvariant } from '../../replay-check/src/invariants/I-04.js';
import { forgetfulWorldProjection } from '../../replay-check/src/mutations/I-04.js';
import { assertGoodPasses, collabRecord, verify } from './collab-record.js';
import { writeExport } from './support.js';

function record(): VerifyRecord {
  const loaded = loadRecord({ kind: 'export', path: writeExport(collabRecord()) }, 'final');
  assert.ok(loaded.ok);
  return loaded.record;
}

test('[I-04] 好记录：按目录发现的 I-04 与 I-01、I-03、I-21 一起都是 pass', async () => {
  await assertGoodPasses(['I-01', 'I-03', 'I-04', 'I-21']);
});

test('[I-04] 真推算规则推这份记录，值变了的 Tracked 字段依据里都有这条事件', () => {
  const outcome = basisInvariant(() => createWorldProjection()).check(record());
  assert.deepEqual(outcome?.violations, []);
  assert.equal(outcome?.checked, collabRecord().length);
});

test('[I-04] 数据缺了推算规则要读的字段：报在那一条上，verify 不当工具出错退出', async () => {
  const events = reseal(collabRecord().map((e) => (e.type === 'approval.requested' ? { ...e, data: { approvalId: 'apr_1', toolCallId: 'tcl_1' } } : e)));
  const report = await verify(events, ['I-04']);
  assert.equal(report.result, 'fail');
  assert.deepEqual(report.invariants[0]?.violations.map((v) => [v.seq, /推算到第 15 条/.test(v.message)]), [[15, true]]);
});

test('[I-04] 推算规则从某条起忘了把这条事件记进依据：从那一条起报出，写明字段路径', () => {
  const outcome = basisInvariant(forgetfulWorldProjection(25)).check(record());
  const first = outcome?.violations[0];
  assert.equal(first?.seq, 25);
  assert.match(first?.message ?? '', /tasks\.tsk_0+2\.status/);
  assert.ok(outcome?.violations.every((v) => v.seq >= 25));
});
