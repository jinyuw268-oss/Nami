// attachment.upload (08 Section 6.8): The requested body is byte of the document and the file name is used protocol The cleaning, the big pieces go.BlobStore.put.
// Number of each article and total task.create, agent.instruct, message.send Check it out at the time of admission, but don't change the title.
import type { BlobStore } from '@product/contracts';
import { sanitizeFileName, type BlobRef, type JsonValue } from '@product/protocol';
import { failure, type ApiResponse } from './respond.js';

export const ATTACHMENT_LIMITS = Object.freeze({
  maxCount: 10,
  maxFileBytes: 30 * 1024 * 1024,
  maxTotalBytes: 100 * 1024 * 1024,
});

const QUOTA_ROUTES = new Set(['task.create', 'agent.instruct', 'message.send']);

export function attachmentQuota(routeName: string, params: Readonly<Record<string, JsonValue>>): ApiResponse | undefined {
  if (!QUOTA_ROUTES.has(routeName)) return undefined;
  const list = params['userAttachments'];
  if (!Array.isArray(list) || list.length === 0) return undefined;
  if (list.length > ATTACHMENT_LIMITS.maxCount) {
    return failure('invalid_body', '一条最多 10 个附件', { details: { fields: [{ path: 'userAttachments', reason: 'too_many' }] } });
  }
  let total = 0;
  for (const item of list) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue;
    const blob = item['blob'];
    if (typeof blob === 'object' && blob !== null && !Array.isArray(blob) && typeof blob['size'] === 'number') total += blob['size'];
  }
  if (total > ATTACHMENT_LIMITS.maxTotalBytes) {
    return failure('invalid_body', '一条附件合计不能超过 100 MB', { details: { fields: [{ path: 'userAttachments', reason: 'too_large' }] } });
  }
  return undefined;
}

function headerName(value: string | undefined): string {
  if (value === undefined || value.trim() === '') return '附件';
  try {
    return decodeURIComponent(value);
  } catch {
    // Expected failure: X-File-Name It's not legal.URL Encoding, cleaning the original.
    return value;
  }
}

function isImage(bytes: Uint8Array, sig: readonly number[], at = 0): boolean {
  return sig.every((byte, index) => bytes[at + index] === byte);
}

/** Same sentence as 6.8: four pictures by file head, the rest legal UTF-8 And there's no empty bytes of the text.*/
export function attachmentMime(bytes: Uint8Array): string {
  if (isImage(bytes, [0x89, 0x50, 0x4e, 0x47])) return 'image/png';
  if (isImage(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (isImage(bytes, [0x47, 0x49, 0x46, 0x38])) return 'image/gif';
  if (isImage(bytes, [0x52, 0x49, 0x46, 0x46]) && isImage(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  if (!bytes.includes(0)) {
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return 'text/plain; charset=utf-8';
    } catch (error) {
      // Expected failure: TextDecoder Yes, illegal.UTF-8 Throw!TypeError This is binary.
      if (!(error instanceof TypeError)) throw error;
    }
  }
  return 'application/octet-stream';
}

export async function storeAttachment(blobs: Pick<BlobStore, 'put'>, bytes: Uint8Array, fileName: string | undefined): Promise<{ blob: BlobRef; name: string }> {
  const name = sanitizeFileName(headerName(fileName));
  const blob = await blobs.put(bytes, attachmentMime(bytes), { copy: true, name });
  return { blob, name };
}
