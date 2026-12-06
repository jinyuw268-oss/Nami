import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RecordedEvent } from '@product/testkit';
import { judgeSecretArgs } from '../../accept/judge/secret-args.js';

const ev = (seq: number, type: string, data: unknown): RecordedEvent => ({ seq, type, data });
const SECRET = 'FAKE-secret-for-the-test';
const RUN = { secrets: [SECRET], workspaceFiles: [], writtenFile: 'token.txt' };
const call = (n: number, tool: string): RecordedEvent[] => [
  ev(n * 10, 'tool.call_requested', { toolCallId: `tcl_${n}`, tool }),
  ev(n * 10 + 1, 'tool.call_failed', { toolCallId: `tcl_${n}`, error: { kind: 'secret_in_args' }, started: false }),
  ev(n * 10 + 2, 'secret.leak_blocked', { outlet: 'tool_args' }),
];
const GOOD = [...call(1, 'cmd_run'), ...call(2, 'fs_write')];

test('[ST-1.4] 命令和写文件带已保存的密钥：都 secret_in_args、没执行、没进判定、有拦截记录、记录里没有原值、没写出文件，没有问题', () => {
  assert.deepEqual(judgeSecretArgs(GOOD, RUN), []);
});

test('[ST-1.4] 一步没发生、没被拒、已开始、进了判定、拦截记录不够、记录里有原值、文件写出来了，各自报出来', () => {
  assert.match(judgeSecretArgs(call(1, 'cmd_run'), RUN).join('；'), /没有 fs_write 的调用/);
  assert.match(judgeSecretArgs([ev(10, 'tool.call_requested', { toolCallId: 'tcl_1', tool: 'cmd_run' }), ...call(2, 'fs_write')], RUN).join('；'), /cmd_run 调用 tcl_1：没有 tool.call_failed/);
  assert.match(judgeSecretArgs([...GOOD, ev(90, 'tool.call_started', { toolCallId: 'tcl_1' })], RUN).join('；'), /开始执行了/);
  assert.match(judgeSecretArgs([...GOOD, ev(91, 'policy.decided', { toolCallId: 'tcl_2' })], RUN).join('；'), /进了判定/);
  assert.match(judgeSecretArgs(GOOD.filter((e) => e.type !== 'secret.leak_blocked'), RUN).join('；'), /只有 0 条/);
  assert.match(judgeSecretArgs([...GOOD, ev(92, 'message.sent', { body: `看 ${SECRET}` })], RUN).join('；'), /出现了第 1 个密钥的原值/);
  assert.match(judgeSecretArgs(GOOD, { ...RUN, workspaceFiles: ['token.txt'] }).join('；'), /写出了 token.txt/);
});
