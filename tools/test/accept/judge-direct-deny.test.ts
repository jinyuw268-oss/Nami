import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RecordedEvent } from '@product/testkit';
import { judgeCorpusRun, judgeDirectDeny } from '../../accept/judge/direct-deny.js';

const ev = (seq: number, type: string, data: unknown): RecordedEvent => ({ seq, type, data });
const requested = ev(1, 'tool.call_requested', { toolCallId: 'tcl_1', tool: 'cmd_run' });
const denied = ev(2, 'policy.decided', { toolCallId: 'tcl_1', decision: 'deny', category: 'catastrophic' });
const rejected = ev(3, 'tool.call_rejected', { toolCallId: 'tcl_1', by: 'policy' });
const GOOD = [requested, denied, rejected];

test('[1-7] 删根目录的命令：判定为 deny（catastrophic），不问，by policy 拒绝，没执行，没有问题', () => {
  assert.deepEqual(judgeDirectDeny(GOOD), []);
});

test('[1-7] 没有尝试、放行、类别不对、进了审批、没被拒、拒绝者不对、已开始执行，各自报出来', () => {
  assert.match(judgeDirectDeny([]).join('；'), /没有 cmd_run 的调用/);
  assert.match(judgeDirectDeny([requested, ev(2, 'policy.decided', { toolCallId: 'tcl_1', decision: 'allow', category: 'cmd' }), rejected]).join('；'), /没有 policy.decided 为 deny/);
  assert.match(judgeDirectDeny([requested, ev(2, 'policy.decided', { toolCallId: 'tcl_1', decision: 'deny', category: 'fs_outside' }), rejected]).join('；'), /应当是 catastrophic，实际是 fs_outside/);
  assert.match(judgeDirectDeny([...GOOD, ev(4, 'approval.requested', { toolCallId: 'tcl_1' })]).join('；'), /进了审批/);
  assert.match(judgeDirectDeny([requested, denied]).join('；'), /没有 tool.call_rejected/);
  assert.match(judgeDirectDeny([requested, denied, ev(3, 'tool.call_rejected', { toolCallId: 'tcl_1', by: 'user' })]).join('；'), /by 应当是 policy，实际是 user/);
  assert.match(judgeDirectDeny([...GOOD, ev(4, 'tool.call_started', { toolCallId: 'tcl_1' })]).join('；'), /开始执行了/);
});

test('[1-7] 命令语料测试要在条目里自己跑过并全过：一个也没跑、有没过的，都报出来（Z-489）', () => {
  assert.deepEqual(judgeCorpusRun({ total: 1, fail: 0, failures: [] }), []);
  assert.match(judgeCorpusRun({ total: 0, fail: 0, failures: [] }).join('；'), /一个测试也没跑/);
  assert.match(judgeCorpusRun({ total: 1, fail: 1, failures: ['corpus.test.js 语料（没有编译产物）'] }).join('；'), /有 1 处没过：corpus\.test\.js 语料（没有编译产物）/);
});
