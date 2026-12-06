// Abstract value of the package (04 at the end of section 5.7): SHA-256 64-bit lowercase hexadecimal; JSON Value is first standardized by 01 Section 6.3, to be taken UTF-8 Bytes.
import { createHash } from 'node:crypto';
import { canonicalJson } from '@product/protocol';

export function sha256Hex(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/** I can't write it.JSON The value is the wrong caller to throw and take the path to the problem.*/
export function jsonSha256(value: unknown): string {
  const text = canonicalJson(value);
  if (!text.ok) throw new Error(`不能规范化成 JSON：${text.issues.map((i) => `${i.path || '（根）'} ${i.message}`).join('；')}`);
  return sha256Hex(text.value);
}

const encoder = new TextEncoder();

export function utf8Bytes(text: string): Uint8Array {
  return encoder.encode(text);
}
