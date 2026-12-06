// Press UTF-8 Character boundary bytes (04 Section 4.4): The bytes are followed by the bytes 10xxxxxx.
const decoder = new TextDecoder();

function isContinuation(bytes: Uint8Array, at: number): boolean {
  const b = bytes[at];
  return b !== undefined && (b & 0xc0) === 0x80;
}

/** Not greater than at the last character boundary.*/
export function boundaryAtOrBefore(bytes: Uint8Array, at: number): number {
  let i = Math.max(0, Math.min(at, bytes.length));
  while (i > 0 && i < bytes.length && isContinuation(bytes, i)) i -= 1;
  return i;
}

/** Not less than at the last character boundary.*/
export function boundaryAtOrAfter(bytes: Uint8Array, at: number): number {
  let i = Math.max(0, Math.min(at, bytes.length));
  while (i < bytes.length && isContinuation(bytes, i)) i += 1;
  return i;
}

export function decode(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}
