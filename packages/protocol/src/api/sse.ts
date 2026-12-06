// SSE 编码（08 第 8.2、8.6 节）：一个 SSE 事件对应一个 StreamFrame，data 是整帧的 JSON、只占一行；只有 event 帧带 id（值是事件序号），
// 所以别的帧不会改写“最后一个事件编号”。解析在 client（08 第 8.2 节末条）。
import type { StreamFrame } from './frames.js';

/** 只给标准 EventSource 的第三方工具看，client 不用。 */
export const SSE_RETRY_MS = 2000;

export function encodeSseRetry(): string {
  return `retry: ${SSE_RETRY_MS}\n\n`;
}

export function encodeSseFrame(frame: StreamFrame): string {
  const id = frame.kind === 'event' ? `id: ${frame.event.seq}\n` : '';
  return `${id}event: ${frame.kind}\ndata: ${JSON.stringify(frame)}\n\n`;
}

const PRIME_LINE_BYTES = 64;

/** 预热：连接建立后先写的注释行，连同换行正好 bytes 个字节；每行 64 字节，与 X0-06 实验里试过的写法相同。 */
export function encodeSsePrime(bytes: number): string {
  if (!Number.isSafeInteger(bytes) || bytes < 0) throw new RangeError(`预热的字节数要是非负整数，实际是 ${bytes}`);
  const full = `:${'x'.repeat(PRIME_LINE_BYTES - 2)}\n`.repeat(Math.floor(bytes / PRIME_LINE_BYTES));
  const rest = bytes % PRIME_LINE_BYTES;
  return full + (rest >= 2 ? `:${'x'.repeat(rest - 2)}\n` : rest === 1 ? '\n' : '');
}
