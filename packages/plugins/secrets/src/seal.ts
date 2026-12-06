// 密钥库的加密封装（03 第 9.4 节：AES-256-GCM，Node 自带 crypto）与指纹（03 第 9.3 节）。
// 随机数（iv、盐、主密钥）由调用方传入：packages/ 里不直接取随机数（CR-08），真实来源在接上契约时注入。
import { createCipheriv, createDecipheriv, createHash, createHmac } from 'node:crypto';

export const MASTER_KEY_BYTES = 32;
export const IV_BYTES = 12;
const TAG_BYTES = 16;

/** vault.json 里一个条目的加密部分，三项都是 base64。 */
export interface SealedEntry { iv: string; data: string; tag: string }

export type Opened = { ok: true; value: string } | { ok: false };

function b64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

function requireLength(name: string, bytes: Uint8Array, length: number): void {
  if (bytes.length !== length) throw new Error(`${name} 应为 ${length} 字节，实际 ${bytes.length} 字节`);
}

/** 密钥位作附加认证数据：条目被挪到别的密钥位就解不开。 */
export function sealEntry(key: Uint8Array, slot: string, value: string, iv: Uint8Array): SealedEntry {
  requireLength('主密钥', key, MASTER_KEY_BYTES);
  requireLength('iv', iv, IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(slot, 'utf8'));
  const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return { iv: b64(iv), data: b64(data), tag: b64(cipher.getAuthTag()) };
}

export function openEntry(key: Uint8Array, slot: string, entry: SealedEntry): Opened {
  const iv = Buffer.from(entry.iv, 'base64');
  const tag = Buffer.from(entry.tag, 'base64');
  if (key.length !== MASTER_KEY_BYTES || iv.length !== IV_BYTES || tag.length !== TAG_BYTES) return { ok: false };
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  decipher.setAAD(Buffer.from(slot, 'utf8'));
  decipher.setAuthTag(tag);
  try {
    const plain = Buffer.concat([decipher.update(Buffer.from(entry.data, 'base64')), decipher.final()]);
    return { ok: true, value: plain.toString('utf8') };
  } catch (error) {
    // 预期失败：主密钥不对或密文被改过，GCM 认证不通过时 final() 抛 Error。
    if (!(error instanceof Error)) throw error;
    return { ok: false };
  }
}

/** 03 第 9.3 节：用安装时生成的随机盐对密钥算 HMAC-SHA256，取前 8 个十六进制字符。 */
export function fingerprint(salt: Uint8Array, value: string): string {
  return createHmac('sha256', salt).update(value, 'utf8').digest('hex').slice(0, 8);
}

/** vault.json 的 masterKeyId，也是 9.6 钥匙串项 account 的后半：由主密钥导出，打开时用来认出主密钥换没换。 */
export function masterKeyIdOf(key: Uint8Array): string {
  return createHash('sha256').update('team-agent vault master key id\0').update(key).digest('hex').slice(0, 16);
}
