import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RecordedEvent } from '@product/testkit';
import { outputByCall, toolCallIds } from '../../accept/support/cmd-events.js';

const ev = (seq: number, type: string, data: Record<string, unknown>): RecordedEvent => ({ seq, type, data });

test('[ST-1.14][ST-1.7] 从执行记录取出命令的工具调用号，并把同一次调用的输出片段拼起来', () => {
  const list = [
    ev(1, 'tool.call_requested', { tool: 'cmd_run', toolCallId: 'a' }),
    ev(2, 'tool.output_delta', { toolCallId: 'a', stream: 'stdout', offset: 0, text: 'hi' }),
    ev(3, 'tool.call_requested', { tool: 'fail', toolCallId: 'b' }),
    ev(4, 'tool.output_delta', { toolCallId: 'a', stream: 'stderr', offset: 2, text: '!' }),
  ];
  assert.deepEqual(toolCallIds(list, 'cmd_run'), ['a']);
  assert.deepEqual(outputByCall(list), { a: 'hi!' });
});
