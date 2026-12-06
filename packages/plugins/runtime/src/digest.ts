// 本包的摘要值写法（04 第 5.7 节末条）：一律 SHA-256、64 位小写十六进制；JSON 值先按 01 第 6.3 节规范化，取 UTF-8 字节。
import { createHash } from 'node:crypto';
import { canonicalJson } from '@product/protocol';

export function sha256Hex(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/** 写不进 JSON 的值是调用方的错，抛出并带上问题所在的路径。 */
export function jsonSha256(value: unknown): string {
  const text = canonicalJson(value);
  if (!text.ok) throw new Error(`不能规范化成 JSON：${text.issues.map((i) => `${i.path || '（根）'} ${i.message}`).join('；')}`);
  return sha256Hex(text.value);
}

const encoder = new TextEncoder();

export function utf8Bytes(text: string): Uint8Array {
  return encoder.encode(text);
}
