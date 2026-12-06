// SSE Encoding (Section 8.2, 8.6): One SSE The event corresponds to one.StreamFrame, data It's a whole frame.JSON, only one line; only event Frame id (value is the event serial number),
// So the other frame doesn't rephrase the "last event number."client (08 Section 8.2, end of section)
import type { StreamFrame } from './frames.js';

/** Only standard EventSource The third party tool looks, client No, I'm fine.*/
export const SSE_RETRY_MS = 2000;

export function encodeSseRetry(): string {
  return `retry: ${SSE_RETRY_MS}\n\n`;
}

export function encodeSseFrame(frame: StreamFrame): string {
  const id = frame.kind === 'event' ? `id: ${frame.event.seq}\n` : '';
  return `${id}event: ${frame.kind}\ndata: ${JSON.stringify(frame)}\n\n`;
}

const PRIME_LINE_BYTES = 64;

/** Preheat: Comment line written after connection is established, and the line change is perfect bytes bytes;64 bytes per line, with X0-06 The same thing was written in the experiment.*/
export function encodeSsePrime(bytes: number): string {
  if (!Number.isSafeInteger(bytes) || bytes < 0) throw new RangeError(`预热的字节数要是非负整数，实际是 ${bytes}`);
  const full = `:${'x'.repeat(PRIME_LINE_BYTES - 2)}\n`.repeat(Math.floor(bytes / PRIME_LINE_BYTES));
  const rest = bytes % PRIME_LINE_BYTES;
  return full + (rest >= 2 ? `:${'x'.repeat(rest - 2)}\n` : rest === 1 ? '\n' : '');
}
