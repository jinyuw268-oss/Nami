// 哈希链（01 第 6.3 节）：hash = sha256(上一条 hash 的 32 个原始字节 ‖ 本条去掉 hash 后的规范化 JSON 的 UTF-8 字节)
// 第一条的“上一条”是空串；规范化用 protocol 的 canonicalJson（RFC 8785）。MemoryJournal 和契约用例都用这一份。
import { createHash } from 'node:crypto';
import { canonicalJson, type EventEnvelope } from '@product/protocol';

/** 信封里有写不进 JSON 的值（NaN、undefined 等）返回 undefined：按 01 第 2.5 节是校验失败。 */
export function tryChainHash(prevHash: string, event: Omit<EventEnvelope, 'hash'> | EventEnvelope): string | undefined {
  const rest: Record<string, unknown> = { ...event };
  delete rest['hash'];
  const text = canonicalJson(rest);
  if (!text.ok) return undefined;
  return createHash('sha256').update(Buffer.from(prevHash, 'hex')).update(text.value, 'utf8').digest('hex');
}

export function chainHash(prevHash: string, event: Omit<EventEnvelope, 'hash'> | EventEnvelope): string {
  const hash = tryChainHash(prevHash, event);
  if (hash === undefined) throw new Error('信封里有写不进 JSON 的值，算不出哈希（01 第 6.3 节）');
  return hash;
}
