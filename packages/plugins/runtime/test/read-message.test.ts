// read_result Read it.msg:<Inform Identification> (04 Section 4.4): The message of the short message can only be read in its entirety.
// I can't read it.result_not_found (same); the text of the subparagraphs and the character boundary picture tool results.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ToolExecContext } from '@product/contracts';
import type { AssignmentId, BlobRef, MessageId } from '@product/protocol';
import { MemoryBlobs } from '@product/testkit';
import { parseMessageRef, readResultTool } from '../src/index.js';

const MSG: MessageId = 'msg_01JD0000000000000000000000';

function ctx(blobs: MemoryBlobs): ToolExecContext {
  return {
    agentId: 'agt_01', assignmentId: 'asg_01', toolCallId: 'tcl_self', rootTaskId: 'tsk_01', layers: [], workspace: '/w',
    signal: new AbortController().signal, emitOutput: () => undefined, blobs,
  };
}

test('[Z-479] parseMessageRef 只认 msg:<消息标识>', () => {
  assert.equal(parseMessageRef(`msg:${MSG}`), MSG);
  assert.equal(parseMessageRef(MSG), null);
  assert.equal(parseMessageRef('msg:tcl_01JD0000000000000000000000'), null);
});

test('[Z-479] read_result 读送到这次分派里的消息全文，分段写法和工具结果一样', async () => {
  const blobs = new MemoryBlobs();
  const stored = await blobs.put(new TextEncoder().encode(`${'乙'.repeat(6000)}尾`), 'text/plain; charset=utf-8');
  const asked: MessageId[] = [];
  const tool = readResultTool({
    resultOf: async () => null,
    messageOf: async (messageId): Promise<{ assignmentId: AssignmentId; full: BlobRef } | null> => {
      asked.push(messageId);
      return { assignmentId: 'asg_01', full: stored };
    },
  });
  const args = tool.validate({ ref: `msg:${MSG}`, offset: 16_383 });
  assert.ok(!('error' in args));
  assert.equal(tool.summarize(args), `读取完整内容：msg:${MSG}，从第 16383 字节起`);
  const out = await tool.execute(args, ctx(blobs));
  assert.equal(out.ok, true);
  const part = out.content[0];
  assert.ok(part !== undefined && part.kind === 'text');
  assert.match(part.text, /^msg:msg_01JD0000000000000000000000 第 16383 至 18003 字节，共 18003 字节（已读完）\n乙+尾$/);
  assert.deepEqual(asked, [MSG]);
});

test('[Z-479] 不是这次分派的、没有的、没装消息查找的，一律 result_not_found，说法一样', async () => {
  const blobs = new MemoryBlobs();
  const stored = await blobs.put(new TextEncoder().encode('别人的消息'), 'text/plain');
  const args = readResultTool({ resultOf: async () => null }).validate({ ref: `msg:${MSG}` });
  assert.ok(!('error' in args));
  const other = await readResultTool({ resultOf: async () => null, messageOf: async () => ({ assignmentId: 'asg_02', full: stored }) }).execute(args, ctx(blobs));
  const none = await readResultTool({ resultOf: async () => null, messageOf: async () => null }).execute(args, ctx(blobs));
  const unwired = await readResultTool({ resultOf: async () => null }).execute(args, ctx(blobs));
  assert.deepEqual(other, none);
  assert.deepEqual(unwired, none);
  assert.equal(none.error?.kind, 'result_not_found');
});
