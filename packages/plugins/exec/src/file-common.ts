// Small pieces shared by document tools: summary, error map, binary judgement (Section 3.3 of 06); FsOpResult The wrong code is the same 06b I'm sorry 13.1 Section).
import { createHash } from 'node:crypto';
import type { FsOpResult } from '@product/contracts';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const BINARY_SNIFF_BYTES = 8192;

export type Failure = Extract<FsOpResult, { ok: false }>;

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function failure(error: Failure['error'], message: string, path?: string): Failure {
  return path === undefined ? { ok: false, error, message } : { ok: false, error, path, message };
}

/** It appears in the text.NUL Be binary.*/
export function looksBinary(bytes: Uint8Array): boolean {
  return bytes.subarray(0, BINARY_SNIFF_BYTES).includes(0);
}

const IMAGE_SIGNATURES: { mime: string; test(bytes: Uint8Array): boolean }[] = [
  { mime: 'image/png', test: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  { mime: 'image/jpeg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/gif', test: (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 },
  { mime: 'image/webp', test: (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 },
];

export function imageMime(bytes: Uint8Array): string | undefined {
  return IMAGE_SIGNATURES.find((signature) => signature.test(bytes))?.mime;
}

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
}

/** The error reported by the system is changed to a tool error code; cross-border writing is carried by the exact path when the system refuses,06 and the Sandbox Interception Record is accordingly written (06 Section 3.2, 4.4, 1st ).*/
export function fromSystemError(error: unknown, path: string): Failure {
  const code = errorCode(error);
  const reason = error instanceof Error ? error.message : String(error);
  if (code === 'ENOENT') return failure('not_found', `不存在：${path}`, path);
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return failure('denied_by_sandbox', `系统拒绝访问：${path}`, path);
  if (code === 'EEXIST' || code === 'ENOTEMPTY') return failure('conflict', `已存在或目录非空：${path}`, path);
  return failure('io_error', reason, path);
}
