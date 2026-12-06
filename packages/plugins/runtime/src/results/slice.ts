// read_result 的分段读取（04 第 4.4 节）：偏移和长度按字节，每次最多 16 KB，起止都落在 UTF-8 字符边界。
import { id, type MessageId, type ToolCallId } from '@product/protocol';
import { boundaryAtOrAfter, boundaryAtOrBefore, decode } from './utf8.js';

export const READ_RESULT_MAX = 16 * 1024;
const toolCallId = id('tcl');

export interface ResultSlice { text: string; start: number; end: number; total: number; done: boolean }

/** 起点落在字符中间时退回这个字符的开头，不丢内容；长度不够一个字符时至少给一个字符，免得原地不动。 */
export function sliceResult(bytes: Uint8Array, opts: { offset?: number; length?: number }): ResultSlice {
  const total = bytes.length;
  const length = Math.min(opts.length ?? READ_RESULT_MAX, READ_RESULT_MAX);
  const start = boundaryAtOrBefore(bytes, opts.offset ?? 0);
  let end = boundaryAtOrBefore(bytes, start + length);
  if (end <= start && start < total) end = boundaryAtOrAfter(bytes, start + 1);
  return { text: decode(bytes.subarray(start, end)), start, end, total, done: end >= total };
}

/** `res:<toolCallId>`；别的写法返回 null。 */
export function parseResultRef(ref: string): ToolCallId | null {
  if (!ref.startsWith('res:')) return null;
  const checked = toolCallId.check(ref.slice(4));
  return checked.ok ? checked.value : null;
}

const messageId = id('msg');

/** `msg:<消息标识>`（被截短的长消息的全文）；别的写法返回 null。 */
export function parseMessageRef(ref: string): MessageId | null {
  if (!ref.startsWith('msg:')) return null;
  const checked = messageId.check(ref.slice(4));
  return checked.ok ? checked.value : null;
}

export function isMessageRef(ref: ToolCallId | MessageId): ref is MessageId {
  return messageId.check(ref).ok;
}
