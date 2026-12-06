import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentId, MessageId } from '@product/protocol';
import { inboxMessage, type InboxMessage } from '../src/agent/inbox.js';

const AGENT = 'agt_00000000000000000000000001' as AgentId;

function message(body: InboxMessage['body']): InboxMessage {
  return {
    messageId: 'msg_00000000000000000000000001' as MessageId, from: { kind: 'user' }, to: { kind: 'agent', agentId: AGENT },
    kind: 'chat', body, seq: 7, status: { value: 'pending' },
  };
}

const textOf = (m: InboxMessage): string => inboxMessage(m).content.map((p) => (p.type === 'text' ? p.text : '')).join('');

test('inbox：正文放在来源标签下面；没截断的不加说明', () => {
  assert.equal(textOf(message('先别动 notes.txt')), '【用户发来的消息】\n先别动 notes.txt');
  assert.equal(textOf(message({ modelText: '先别动 notes.txt' })), '【用户发来的消息】\n先别动 notes.txt');
});

test('inbox：正文超过 16 KB 被截断（truncated）的，末尾写明共多少、怎么用 read_result 读全文（Z-479 第 2 条，同 04 第 4.4 节）', () => {
  const ref = { hash: 'a'.repeat(64), size: 40_000, mime: 'text/plain; charset=utf-8' };
  const text = textOf(message({ modelText: '很长的说明……', truncated: true, fullRef: ref }));
  assert.equal(text, '【用户发来的消息】\n很长的说明……\n（这条消息共 40 KB，这里只有开头一部分；完整内容见 `msg:msg_00000000000000000000000001`，可用 `read_result` 分段读取）');
});

test('inbox：标了截断却没有全文引用的，照实说读不到全文', () => {
  const text = textOf(message({ modelText: '很长的说明……', truncated: true }));
  assert.equal(text, '【用户发来的消息】\n很长的说明……\n（这条消息超过 16 KB，这里只有开头一部分；全文没有存下来，读不到）');
});
