// 按 UTF-8 字符边界切字节（04 第 4.4 节）：续字节是 10xxxxxx。
const decoder = new TextDecoder();

function isContinuation(bytes: Uint8Array, at: number): boolean {
  const b = bytes[at];
  return b !== undefined && (b & 0xc0) === 0x80;
}

/** 不大于 at 的最近一个字符边界。 */
export function boundaryAtOrBefore(bytes: Uint8Array, at: number): number {
  let i = Math.max(0, Math.min(at, bytes.length));
  while (i > 0 && i < bytes.length && isContinuation(bytes, i)) i -= 1;
  return i;
}

/** 不小于 at 的最近一个字符边界。 */
export function boundaryAtOrAfter(bytes: Uint8Array, at: number): number {
  let i = Math.max(0, Math.min(at, bytes.length));
  while (i < bytes.length && isContinuation(bytes, i)) i += 1;
  return i;
}

export function decode(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}
