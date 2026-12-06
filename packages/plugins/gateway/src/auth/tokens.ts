// 令牌（08 第 3.1 节）：前缀加 32 字节密码学随机数的 base64url；服务端只存 SHA-256 摘要。
// 安全随机数由装配根注入（CR-08；真实实现登记豁免），测试给确定的字节。
import { createHash } from 'node:crypto';
import type { PluginContext } from '@product/contracts';

/** 真随机源：PluginContext.secureRandom；random 是可重放的伪随机，不能拿来生成令牌。 */
export type SecureRandom = PluginContext['secureRandom'];

export type TokenPrefix = 'lgc' | 'ses' | 'dvt';

const TOKEN_BYTES = 32;

export function newToken(prefix: TokenPrefix, random: SecureRandom): string {
  const bytes = random.bytes(TOKEN_BYTES);
  if (bytes.length !== TOKEN_BYTES) throw new Error(`安全随机数要给 ${TOKEN_BYTES} 字节，实际 ${bytes.length}`);
  return `${prefix}_${Buffer.from(bytes).toString('base64url')}`;
}

/** 内存里的表以摘要为键：摘要由对方给的令牌单向算出，查表时间的差异推不出令牌（08 第 3.1 节“内存缓存”）。 */
export function tokenDigest(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
