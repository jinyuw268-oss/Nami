// Seal the key library (03 Section 9.4: AES-256-GCM, Node Bring your own crypto) and fingerprints (03 Section 9.3.
// Random number (%2)iv, salt, primary key) is entered by the caller: packages/Do not directly take random numbers in (CR-08 The real source injects it when it's contracted.
import { createCipheriv, createDecipheriv, createHash, createHmac } from 'node:crypto';

export const MASTER_KEY_BYTES = 32;
export const IV_BYTES = 12;
const TAG_BYTES = 16;

/** vault.json The encryption part of one of the entries, all three.base64. */
export interface SealedEntry { iv: string; data: string; tag: string }

export type Opened = { ok: true; value: string } | { ok: false };

function b64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

function requireLength(name: string, bytes: Uint8Array, length: number): void {
  if (bytes.length !== length) throw new Error(`${name} 应为 ${length} 字节，实际 ${bytes.length} 字节`);
}

/** Key for additional authentication data: the entry is moved to another key and cannot be unsolved.*/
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
    // The key is not right or the text has been altered, and the key is not in the right place.GCM When authentication is not passed final () Throw Error.
    if (!(error instanceof Error)) throw error;
    return { ok: false };
  }
}

/** Section 9.3: Calculated with random salt generated at installation HMAC-SHA256, remove 8 hexadecimal characters.*/
export function fingerprint(salt: Uint8Array, value: string): string {
  return createHmac('sha256', salt).update(value, 'utf8').digest('hex').slice(0, 8);
}

/** vault.json It's...masterKeyId And 9.6 Key Threads account Second half: Exported from the primary key, used to recognize the main key for change.*/
export function masterKeyIdOf(key: Uint8Array): string {
  return createHash('sha256').update('team-agent vault master key id\0').update(key).digest('hex').slice(0, 16);
}
