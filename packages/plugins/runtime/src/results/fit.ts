// The part of the tool that is placed in the context (04 Section 4.4). The complete result is stored in large sections by a pipe (04 Section 4.4).tool.call_finished.result This is just the intercept.
import type { ToolCallId } from '@product/protocol';
import { utf8Bytes } from '../digest.js';
import { boundaryAtOrAfter, boundaryAtOrBefore, decode } from './utf8.js';

const KB = 1024;

/** 04 Default value for Section 3.7.*/
export interface ResultLimits {
  /** It's not going to be in there as it is.*/
  inline: number;
  head: number;
  tail: number;
  /** The same group is then scaled back when it is exceeded.*/
  batch: number;
  /** At least that's how much each is kept when the scale is down.*/
  minEach: number;
}

export const RESULT_LIMITS: Readonly<ResultLimits> = { inline: 16 * KB, head: 6 * KB, tail: 2 * KB, batch: 32 * KB, minEach: 2 * KB };

function truncate(bytes: Uint8Array, toolCallId: string, head: number, tail: number): string {
  const headEnd = boundaryAtOrBefore(bytes, head);
  const tailStart = Math.max(headEnd, boundaryAtOrAfter(bytes, bytes.length - tail));
  const omitted = tailStart - headEnd;
  return [
    decode(bytes.subarray(0, headEnd)),
    `（省略 ${Math.ceil(omitted / KB)} KB）`,
    decode(bytes.subarray(tailStart)),
    `完整结果见 \`res:${toolCallId}\`，可用 \`read_result\` 分段读取`,
  ].join('\n');
}

export function fitToolResult(text: string, toolCallId: ToolCallId | string, limits: ResultLimits = RESULT_LIMITS): string {
  const bytes = utf8Bytes(text);
  return bytes.length <= limits.inline ? text : truncate(bytes, toolCallId, limits.head, limits.tail);
}

/** Returns the same text in the same order, each call to the context. The beginning and end of the scaling is still 3:1 minutes, taken from the complete result.*/
export function fitBatch(items: readonly { toolCallId: ToolCallId | string; text: string }[], limits: ResultLimits = RESULT_LIMITS): string[] {
  const fitted = items.map((item) => fitToolResult(item.text, item.toolCallId, limits));
  const sizes = fitted.map((f) => utf8Bytes(f).length);
  const total = sizes.reduce((sum, n) => sum + n, 0);
  if (total <= limits.batch) return fitted;
  return items.map((item, i) => {
    const size = sizes[i] ?? 0;
    const budget = Math.max(limits.minEach, Math.floor((size * limits.batch) / total));
    if (size <= budget) return fitted[i] ?? item.text;
    const head = Math.floor((budget * limits.head) / (limits.head + limits.tail));
    return truncate(utf8Bytes(item.text), item.toolCallId, head, budget - head);
  });
}
