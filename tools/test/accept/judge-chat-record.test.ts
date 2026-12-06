import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RecordedEvent } from '@product/testkit';
import { decideChatOrder, judgeNotesRecord, judgeToolCallTrace } from '../../accept/judge/chat-record.js';

const NOTES = '1. 回复邮件\n2. 整理发票\n3. 写周报\n';
const AGENT = { kind: 'agent', agentId: 'agt_1' };

function ev(seq: number, type: string, data: unknown = {}): RecordedEvent {
  return { seq, type, data };
}

/** It's normal once. 1-1:Model Call → Write a file → Result → Model Call → Delivery → Mission accomplished. → Response. */
function good(): RecordedEvent[] {
  return [
    ev(1, 'task.created', { taskId: 'tsk_1' }),
    ev(2, 'model.call_started', { callId: 'mdl_1' }),
    ev(3, 'model.call_finished', { callId: 'mdl_1' }),
    ev(4, 'tool.call_requested', { toolCallId: 'tcl_1', tool: 'fs_write', args: { path: 'notes.txt' } }),
    ev(5, 'tool.call_started', { toolCallId: 'tcl_1' }),
    ev(6, 'tool.call_finished', { toolCallId: 'tcl_1', ok: true }),
    ev(7, 'model.call_started', { callId: 'mdl_2' }),
    ev(8, 'model.call_finished', { callId: 'mdl_2' }),
    ev(9, 'tool.call_requested', { toolCallId: 'tcl_2', tool: 'deliver', args: {} }),
    ev(10, 'tool.call_started', { toolCallId: 'tcl_2' }),
    ev(11, 'task.completed', { taskId: 'tsk_1' }),
    ev(12, 'message.sent', { from: AGENT, to: { kind: 'user' }, kind: 'chat' }),
    ev(13, 'tool.call_finished', { toolCallId: 'tcl_2', ok: true }),
  ];
}

test('[1-1] 记录部分：文件三行、模型调用在前、写文件有结果、任务完成、答复发给用户，就通过', () => {
  assert.deepEqual(judgeNotesRecord(good(), NOTES), []);
});

test('[1-1] 文件没生成、不是三行、写文件失败、没有答复、任务失败，各自都要报', () => {
  assert.match(judgeNotesRecord(good(), undefined).join('\n'), /notes\.txt 没生成/);
  assert.match(judgeNotesRecord(good(), '1. 只有一行\n').join('\n'), /三行.*1 行/);
  assert.match(judgeNotesRecord(good(), '1\n2\n3\n4\n').join('\n'), /三行.*4 行/);
  const failedWrite = good().map((e) => (e.seq === 6 ? ev(6, 'tool.call_finished', { toolCallId: 'tcl_1', ok: false }) : e));
  assert.match(judgeNotesRecord(failedWrite, NOTES).join('\n'), /写文件.*没有成功/);
  assert.match(judgeNotesRecord(good().filter((e) => e.type !== 'message.sent'), NOTES).join('\n'), /答复/);
  const failedTask = good().map((e) => (e.type === 'task.completed' ? ev(e.seq, 'task.failed', {}) : e));
  assert.match(judgeNotesRecord(failedTask, NOTES).join('\n'), /task\.completed.*task\.failed|任务没有完成/);
});

test('[1-1] 顺序不对要报：答复早于写文件的结果，或者写文件早于任何模型调用', () => {
  const early = good().map((e) => (e.type === 'message.sent' ? ev(5.5, e.type, e.data) : e)).sort((a, b) => a.seq - b.seq);
  assert.match(judgeNotesRecord(early, NOTES).join('\n'), /顺序/);
  const noModel = good().filter((e) => !e.type.startsWith('model.'));
  assert.match(judgeNotesRecord(noModel, NOTES).join('\n'), /顺序|模型调用/);
});

test('[1-1][1-2] 记录和界面两半都没有问题才通过；任一半有问题就不通过，不拿一半算通过', () => {
  const passed = decideChatOrder([], [], ['记录通过', '界面通过']);
  assert.equal(passed.status, 'pass');
  assert.deepEqual([...passed.notes], ['记录通过', '界面通过']);
  const recordBad = decideChatOrder(['notes.txt 没生成'], [], ['记录通过']);
  assert.equal(recordBad.status, 'fail');
  assert.deepEqual([...recordBad.notes], ['notes.txt 没生成']);
  const uiBad = decideChatOrder([], ['界面用例 chat-order：退出码 1'], ['界面通过']);
  assert.equal(uiBad.status, 'fail');
  assert.deepEqual([...uiBad.notes], ['界面用例 chat-order：退出码 1']);
});

test('[1-2] 工具调用的轨迹：每次 requested 恰有一个结束（finished、failed、rejected 之一），数量相等；一次都没有算没做成', () => {
  const trace = judgeToolCallTrace(good());
  assert.deepEqual(trace.problems, []);
  assert.equal(trace.calls, 2);
  const open = good().filter((e) => e.seq !== 13);
  assert.match(judgeToolCallTrace(open).problems.join('\n'), /tcl_2.*没有结束/);
  const twice = [...good(), ev(14, 'tool.call_failed', { toolCallId: 'tcl_1' })];
  assert.match(judgeToolCallTrace(twice).problems.join('\n'), /tcl_1.*2 次结束/);
  const stray = [...good(), ev(14, 'tool.call_finished', { toolCallId: 'tcl_9', ok: true })];
  assert.match(judgeToolCallTrace(stray).problems.join('\n'), /tcl_9.*没有对应的 tool\.call_requested/);
  assert.match(judgeToolCallTrace([ev(1, 'task.created')]).problems.join('\n'), /一次工具调用都没有/);
});
