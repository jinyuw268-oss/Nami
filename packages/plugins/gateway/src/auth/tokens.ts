// token (08 Section 3.1): prefix with 32 byte code science random number base64url;services only SHA-256 Summary
// Safety random numbers injected by assembly root (CR-08; genuine realization of registration exemption) and test to determine bytes...
import { createHash } from 'node:crypto';
import type { PluginContext } from '@product/contracts';

/** Real random source: PluginContext.secureRandom; random It's replayable, false random, not a token.*/
export type SecureRandom = PluginContext['secureRandom'];

export type TokenPrefix = 'lgc' | 'ses' | 'dvt';

const TOKEN_BYTES = 32;

export function newToken(prefix: TokenPrefix, random: SecureRandom): string {
  const bytes = random.bytes(TOKEN_BYTES);
  if (bytes.length !== TOKEN_BYTES) throw new Error(`安全随机数要给 ${TOKEN_BYTES} 字节，实际 ${bytes.length}`);
  return `${prefix}_${Buffer.from(bytes).toString('base64url')}`;
}

/** The memory table is summarized: the summary is calculated by the token PV of the other party, and the difference in time of the checkout does not lead to the token.*/
export function tokenDigest(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
