// 工具结果放进上下文的那一部分（04 第 4.4 节）。完整结果由管线存成大块内容（tool.call_finished.result），这里只管截取。
import type { ToolCallId } from '@product/protocol';
import { utf8Bytes } from '../digest.js';
import { boundaryAtOrAfter, boundaryAtOrBefore, decode } from './utf8.js';

const KB = 1024;

/** 04 第 3.7 节的默认值。 */
export interface ResultLimits {
  /** 不超过它原样放进来。 */
  inline: number;
  head: number;
  tail: number;
  /** 同一批合计超过它时按比例再压缩。 */
  batch: number;
  /** 按比例压缩时每个至少保留这么多。 */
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

/** 按原顺序返回同一批每个调用放进上下文的文字。按比例压缩时开头与结尾仍按 3:1 分，都从完整结果里取。 */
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
