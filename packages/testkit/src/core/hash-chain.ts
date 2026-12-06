// Hash chain (01 Section 6.3): hash = sha256 (Purple Article)hash 32 original bytes of this article hash The post-normativeization JSON It's...UTF-8 bytes)
// The first one is an empty string; it's a standardized one.protocol It's...canonicalJson (RFC 8785).MemoryJournal And this one for the contract.
import { createHash } from 'node:crypto';
import { canonicalJson, type EventEnvelope } from '@product/protocol';

/** It's not in the envelope.JSON Value (%2)NaN, undefined Waiting) Back undefined: Press 01 Section 2.5 to be verified as failure.*/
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
