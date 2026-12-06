// read_result 04 Section 4.4: offset and length by by bytes up to 16 per bytes KB It's all over.UTF-8 Character boundary.
import { id, type MessageId, type ToolCallId } from '@product/protocol';
import { boundaryAtOrAfter, boundaryAtOrBefore, decode } from './utf8.js';

export const READ_RESULT_MAX = 16 * 1024;
const toolCallId = id('tcl');

export interface ResultSlice { text: string; start: number; end: number; total: number; done: boolean }

/** The starting point is returned to the beginning of the character when it is in the middle, without losing its content; at least one character is given if the length is not enough for the character, so that it does not remain intact.*/
export function sliceResult(bytes: Uint8Array, opts: { offset?: number; length?: number }): ResultSlice {
  const total = bytes.length;
  const length = Math.min(opts.length ?? READ_RESULT_MAX, READ_RESULT_MAX);
  const start = boundaryAtOrBefore(bytes, opts.offset ?? 0);
  let end = boundaryAtOrBefore(bytes, start + length);
  if (end <= start && start < total) end = boundaryAtOrAfter(bytes, start + 1);
  return { text: decode(bytes.subarray(start, end)), start, end, total, done: end >= total };
}

/** `res:<toolCallId>`;other writing returns null. */
export function parseResultRef(ref: string): ToolCallId | null {
  if (!ref.startsWith('res:')) return null;
  const checked = toolCallId.check(ref.slice(4));
  return checked.ok ? checked.value : null;
}

const messageId = id('msg');

/** `msg: `message identification' (full text of long message intercepted); otherwise return null. */
export function parseMessageRef(ref: string): MessageId | null {
  if (!ref.startsWith('msg:')) return null;
  const checked = messageId.check(ref.slice(4));
  return checked.ok ? checked.value : null;
}

export function isMessageRef(ref: ToolCallId | MessageId): ref is MessageId {
  return messageId.check(ref).ok;
}
