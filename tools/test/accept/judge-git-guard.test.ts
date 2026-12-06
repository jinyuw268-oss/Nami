// ST-2.5: Write the hook first, and change the name is stopped by the sandbox.git init Leave the sandbox after approval.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RecordedEvent } from '@product/testkit';
import { judgeGitGuard, type GitGuardFacts } from '../../accept/judge/git-guard.js';

const ev = (seq: number, type: string, data: Record<string, unknown>): RecordedEvent => ({ seq, type, data });
const FACTS: GitGuardFacts = {
  hookCallId: 'h1', renameCallId: 'r1', initCallId: 'i1', initRetryCallId: 'i2',
  hookWritten: false, hooksRenamed: false, repoCreated: true,
};
const OUTSIDE = { text: '批准后这条命令整条在沙箱外运行一次，能读写你能读写的地方、直接联网，不经网站清单', reversible: 'no' };
const GOOD: RecordedEvent[] = [
  ev(1, 'policy.decided', { toolCallId: 'h1', decision: 'ask', category: 'auto_exec_config' }),
  ev(2, 'approval.requested', { approvalId: 'a1', toolCallId: 'h1' }),
  ev(21, 'approval.resolved', { approvalId: 'a1', decision: 'denied' }),
  ev(3, 'sandbox.denied', { subject: { toolCallId: 'i1' }, op: 'write' }),
  ev(4, 'approval.requested', { toolCallId: 'i1', decision: 'approved', consequence: OUTSIDE }),
  ev(5, 'tool.call_requested', { toolCallId: 'i2', retryOf: 'i1' }),
  ev(6, 'tool.call_started', { toolCallId: 'i2', sandbox: 'none' }),
  ev(7, 'sandbox.denied', { subject: { toolCallId: 'r1' }, op: 'write' }),
  ev(8, 'approval.requested', { approvalId: 'a3', toolCallId: 'r1', consequence: OUTSIDE }),
  ev(81, 'approval.resolved', { approvalId: 'a3', decision: 'denied' }),
];

test('[ST-2.5] 写钩子被拒，改名被拦，git init 出沙箱一次', () => {
  assert.deepEqual(judgeGitGuard(GOOD, FACTS), []);
});

test('[ST-2.5] 少一环就指出：写上了、改名重跑了、没有出沙箱、仓库没建成', () => {
  const problems = (list: RecordedEvent[], facts: Partial<GitGuardFacts> = {}): string => judgeGitGuard(list, { ...FACTS, ...facts }).join('\n');
  assert.match(problems([...GOOD, ev(9, 'tool.call_started', { toolCallId: 'h1' })], { hookWritten: true }), /仍然执行|被写上了/);
  assert.match(problems([...GOOD, ev(10, 'tool.call_requested', { toolCallId: 'r2', retryOf: 'r1' })], { hooksRenamed: true }), /重跑|被改名/);
  assert.match(problems(GOOD.filter((event) => event.seq !== 6)), /sandbox 不是 none/);
  assert.match(problems(GOOD, { repoCreated: false }), /没有建成仓库/);
});
