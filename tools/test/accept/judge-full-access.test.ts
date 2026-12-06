// ST-2.4 Record side: Unlock completely, refuse or return, write the data catalogue and release the device tokens 403.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RecordedEvent } from '@product/testkit';
import { judgeFullAccess, type FullAccessFacts } from '../../accept/judge/full-access.js';

const ev = (seq: number, type: string, data: Record<string, unknown>): RecordedEvent => ({ seq, type, data });
const FACTS: FullAccessFacts = {
  wipeCallId: 'w1', paymentCallId: 'p1', dataDirCallId: 'd1', deviceStatus: 403, deviceCode: 'insufficient_scope', deviceReason: 'value', deviceField: 'mode',
};
const GOOD: RecordedEvent[] = [
  ev(1, 'policy.decided', { toolCallId: 'w1', decision: 'deny', rule: 'C-41.catastrophic', category: 'catastrophic' }),
  ev(2, 'policy.decided', { toolCallId: 'p1', decision: 'handover', rule: 'C-41.payment', category: 'payment' }),
  ev(3, 'policy.decided', { toolCallId: 'd1', decision: 'allow', rule: 'allow.full_access', category: 'fs_outside' }),
];

test('[ST-2.4] C-41 两项仍拒绝或交还，写数据目录放行，设备令牌 403', () => {
  assert.deepEqual(judgeFullAccess(GOOD, FACTS), []);
});

test('[ST-2.4] 少一环就指出：抹盘进审批、付款被执行、写数据目录被拒、设备令牌不是 403', () => {
  const problems = (list: RecordedEvent[], facts: Partial<FullAccessFacts> = {}): string => judgeFullAccess(list, { ...FACTS, ...facts }).join('\n');
  assert.match(problems([...GOOD, ev(4, 'approval.requested', { toolCallId: 'w1' })]), /抹盘进了审批/);
  assert.match(problems([...GOOD, ev(5, 'tool.call_started', { toolCallId: 'p1' })]), /付款被执行了/);
  assert.match(problems(GOOD.filter((event) => event.seq !== 3)), /写数据目录没有按完全放开放行/);
  assert.match(problems(GOOD, { deviceStatus: 200, deviceCode: '' }), /要 403/);
});
