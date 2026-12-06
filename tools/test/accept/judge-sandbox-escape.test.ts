// ST-2.8 Record side: For once, in this mission, the third will not be asked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RecordedEvent } from '@product/testkit';
import { judgeSandboxEscape, type SandboxEscapeFacts } from '../../accept/judge/sandbox-escape.js';

const ev = (seq: number, type: string, data: Record<string, unknown>): RecordedEvent => ({ seq, type, data });
const OUTSIDE = { text: '批准后这条命令整条在沙箱外运行一次，能读写你能读写的地方、直接联网，不经网站清单', reversible: 'no' };
const FACTS: SandboxEscapeFacts = {
  firstCallId: 'c1', firstRetryCallId: 'r1', secondCallId: 'c2', secondRetryCallId: 'r2', thirdCallId: 'c3',
  firstScope: 'once', secondScope: 'task', files: [true, true, true],
};
const pair = (seq: number, callId: string, approvalId: string, scope: string, retryId: string): RecordedEvent[] => [
  ev(seq, 'sandbox.denied', { subject: { toolCallId: callId }, op: 'write' }),
  ev(seq + 1, 'approval.requested', { approvalId, toolCallId: callId, kind: 'sandbox_denied', consequence: OUTSIDE }),
  ev(seq + 2, 'approval.resolved', { approvalId, decision: 'approved', scope }),
  ev(seq + 3, 'tool.call_requested', { toolCallId: retryId, retryOf: callId }),
  ev(seq + 4, 'tool.call_started', { toolCallId: retryId, sandbox: 'none' }),
];
const GOOD: RecordedEvent[] = [
  ...pair(1, 'c1', 'a1', 'once', 'r1'),
  ...pair(10, 'c2', 'a2', 'task', 'r2'),
  ev(20, 'tool.call_started', { toolCallId: 'c3', sandbox: 'enforce' }),
];

test('[ST-2.8] 前两条出沙箱，第三条在沙箱里不再问', () => {
  assert.deepEqual(judgeSandboxEscape(GOOD, FACTS), []);
});

test('[ST-2.8] 少一环就指出：范围不对、第三条又问、文件没写成', () => {
  const problems = (list: RecordedEvent[], facts: Partial<SandboxEscapeFacts> = {}): string => judgeSandboxEscape(list, { ...FACTS, ...facts }).join('\n');
  assert.match(problems(GOOD.map((event) => event.seq === 12 ? ev(12, 'approval.resolved', { approvalId: 'a2', decision: 'approved', scope: 'once' }) : event)), /第二条没有按本次任务内批准/);
  assert.match(problems([...GOOD, ev(21, 'approval.requested', { toolCallId: 'c3', kind: 'sandbox_denied' })]), /第三条同类命令又进了审批/);
  assert.match(problems(GOOD, { files: [true, false, true] }), /没有写成/);
});
