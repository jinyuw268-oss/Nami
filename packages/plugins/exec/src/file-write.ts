// File tools that change things: fs_write, fs_edit, fs_move, fs_delete, fs_mkdir (06 Section 3.3 ). Path is already real.
// Write first, write temporary files under the same directory and change names. Readers will not see half the documents written.
// Only this time was the target file itself, and the creation of the same directory temporary file was not in the realm and the system rejected: then the target file was written directly.
// Cross-border writing is rejected by the system, with the error and the exact path (file-common.ts).
import type { Stats } from 'node:fs';
import { cp, lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { isInside } from './paths.js';
import type { BlobStore, FsOp, FsOpResult } from '@product/contracts';
import type { BlobRef } from '@product/protocol';
import { MAX_FILE_BYTES, failure, looksBinary, sha256Hex } from './file-common.js';

/** Delete backup: Single file 10 MB Total, within 100 MB Within (06 Section 3.3)fs_delete). */
export const BACKUP_FILE_BYTES = 10 * 1024 * 1024;
export const BACKUP_TOTAL_BYTES = 100 * 1024 * 1024;
const MAX_LISTED_DELETES = 500;

type WriteOp = Extract<FsOp, { op: 'write' }>;
type EditOp = Extract<FsOp, { op: 'edit' }>;
type MoveOp = Extract<FsOp, { op: 'move' }>;
type DeleteOp = Extract<FsOp, { op: 'delete' }>;

let temporaryCounter = 0;

async function statOrUndefined(target: string): Promise<Stats | undefined> {
  try {
    return await lstat(target);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return undefined;
    throw error;
  }
}

function accessDenied(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error.code === 'EPERM' || error.code === 'EACCES');
}

async function replaceFile(real: string, bytes: Uint8Array, mode: number | undefined): Promise<void> {
  temporaryCounter += 1;
  const temporary = join(dirname(real), `.${basename(real)}.tmp-${process.pid}-${temporaryCounter}`);
  const options = mode === undefined ? {} : { mode };
  try {
    await writeFile(temporary, bytes, options);
  } catch (error) {
    await rm(temporary, { force: true });
    if (!accessDenied(error)) throw error;
    // Expected failure: The same catalogue provisional document is not in this approval... is awarded to the target document itself, written directly.
    await writeFile(real, bytes, options);
    return;
  }
  try {
    await rename(temporary, real);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

export async function writeOp(op: WriteOp, real: string): Promise<FsOpResult> {
  const bytes = new TextEncoder().encode(op.content);
  if (bytes.length > MAX_FILE_BYTES) return failure('too_large', `内容 ${bytes.length} 字节，超过 ${MAX_FILE_BYTES} 字节的上限`, real);
  const existing = await statOrUndefined(real);
  if (existing?.isDirectory() === true) return failure('io_error', `是目录，不能当文件写：${real}`, real);
  if (op.expectedHash !== undefined) {
    if (existing === undefined) return failure('conflict', `文件已不存在，对不上 expectedHash：${real}`, real);
    const current = sha256Hex(await readFile(real));
    if (current !== op.expectedHash) return failure('conflict', `文件已被改过（当前 sha256 ${current}）：${real}`, real);
  }
  await mkdir(dirname(real), { recursive: true });
  await replaceFile(real, bytes, existing === undefined ? undefined : existing.mode & 0o7777);
  return {
    ok: true,
    data: { bytes: bytes.length, sha256: sha256Hex(bytes), created: existing === undefined },
    effects: existing === undefined ? { created: [real], modified: [], deleted: [] } : { created: [], modified: [real], deleted: [] },
  };
}

export async function editOp(op: EditOp, real: string): Promise<FsOpResult> {
  const existing = await statOrUndefined(real);
  if (existing === undefined) return failure('not_found', `不存在：${real}`, real);
  if (existing.isDirectory()) return failure('io_error', `是目录：${real}`, real);
  if (existing.size > MAX_FILE_BYTES) return failure('too_large', `文件 ${existing.size} 字节，超过 ${MAX_FILE_BYTES} 字节的上限`, real);
  const original = await readFile(real);
  if (looksBinary(original)) return failure('binary', `二进制文件，不能按文字替换：${real}`, real);
  if (op.expectedHash !== undefined && sha256Hex(original) !== op.expectedHash) return failure('conflict', `文件已被改过：${real}`, real);
  let text = new TextDecoder().decode(original);
  let replacements = 0;
  for (const [index, edit] of op.edits.entries()) {
    if (edit.old === '') return failure('io_error', `第 ${index + 1} 处的 old 不能为空`, real);
    const parts = text.split(edit.old);
    const found = parts.length - 1;
    if (found === 0) return failure('not_found', `第 ${index + 1} 处的 old 在文件里找不到；文件没有改`, real);
    if (found > 1 && edit.replaceAll !== true) return failure('not_unique', `第 ${index + 1} 处的 old 在文件里出现 ${found} 次，要全部替换请写 replaceAll；文件没有改`, real);
    text = parts.join(edit.new);
    replacements += found;
  }
  const bytes = new TextEncoder().encode(text);
  await replaceFile(real, bytes, existing.mode & 0o7777);
  return { ok: true, data: { sha256: sha256Hex(bytes), bytes: bytes.length, replacements }, effects: { created: [], modified: [real], deleted: [] } };
}

export async function moveOp(op: MoveOp, from: string, to: string): Promise<FsOpResult> {
  const source = await statOrUndefined(from);
  if (source === undefined) return failure('not_found', `不存在：${from}`, from);
  if (source.isDirectory() && isInside(from, to)) return failure('io_error', `不能把目录移进它自己里面：${to}`, to);
  const target = await statOrUndefined(to);
  if (target !== undefined) {
    if (op.overwrite !== true) return failure('conflict', `目标已存在，要覆盖请写 overwrite：${to}`, to);
    if (target.isDirectory()) return failure('conflict', `目标是目录，不能覆盖：${to}`, to);
  }
  await mkdir(dirname(to), { recursive: true });
  try {
    await rename(from, to);
  } catch (error) {
    if (typeof error !== 'object' || error === null || !('code' in error) || error.code !== 'EXDEV') throw error;
    // I can't change my name across the device: copy it and delete it.
    await cp(from, to, { recursive: true, force: op.overwrite === true });
    await rm(from, { recursive: true });
  }
  return { ok: true, data: { from, to }, effects: { created: [], modified: [], deleted: [], moved: [{ from, to }] } };
}

interface Tally { files: string[]; bytes: number; sizes: Map<string, number> }

async function tally(real: string, into: Tally): Promise<void> {
  const stat = await lstat(real);
  if (stat.isDirectory()) {
    for (const name of await readdir(real)) await tally(join(real, name), into);
    return;
  }
  into.files.push(real);
  into.bytes += stat.size;
  into.sizes.set(real, stat.isFile() ? stat.size : -1);
}

interface InspectedDelete { stat: Stats; counted: Tally }

async function inspectDelete(op: DeleteOp, real: string): Promise<InspectedDelete | { failure: FsOpResult }> {
  const stat = await statOrUndefined(real);
  if (stat === undefined) return { failure: failure('not_found', `不存在：${real}`, real) };
  if (stat.isDirectory() && op.recursive !== true && (await readdir(real)).length > 0) {
    return { failure: failure('conflict', `目录非空，要连里面一起删请写 recursive：${real}`, real) };
  }
  const counted: Tally = { files: [], bytes: 0, sizes: new Map() };
  await tally(real, counted);
  return { stat, counted };
}

function listedDeletes(real: string, counted: Tally): string[] {
  return counted.files.length > MAX_LISTED_DELETES || counted.files.length === 0 ? [real] : counted.files;
}

/** Only the documents to be deleted are being copied to the temporary deposit without deleting the original document (paragraph 1).data- Yes.backedUp It's the number of final results.*/
export async function prepareDelete(op: DeleteOp, real: string, blobs: BlobStore): Promise<FsOpResult> {
  const inspected = await inspectDelete(op, real);
  if ('failure' in inspected) return inspected.failure;
  const backups: BlobRef[] = [];
  let backedUpBytes = 0;
  let skipped = 0;
  for (const file of inspected.counted.files) {
    const size = inspected.counted.sizes.get(file) ?? -1;
    if (size < 0 || size > BACKUP_FILE_BYTES || backedUpBytes + size > BACKUP_TOTAL_BYTES) { skipped += 1; continue; }
    // File backup is stored as it is (in original)copy): The contents are not rewritten without de-sensitization, the key saved in the hit is marked only by reference (01 Section 6.4)
    backups.push(await blobs.put(await readFile(file), 'application/octet-stream', { copy: true }));
    backedUpBytes += size;
  }
  return {
    ok: true,
    data: { files: inspected.counted.files.length, bytes: inspected.counted.bytes, backedUp: backups.length, notBackedUp: skipped },
    effects: { created: [], modified: [], deleted: listedDeletes(real, inspected.counted), backups },
  };
}

/** Second paragraph: Backup of original file is in the library, only deleted here.backedUp From the first paragraph data Fill it out, there's no duplicate backup.*/
export async function finishDelete(op: DeleteOp, real: string): Promise<FsOpResult> {
  const inspected = await inspectDelete(op, real);
  if ('failure' in inspected) return inspected.failure;
  await rm(real, { recursive: inspected.stat.isDirectory(), force: false });
  return {
    ok: true,
    data: { files: inspected.counted.files.length, bytes: inspected.counted.bytes, backedUp: 0, notBackedUp: 0 },
    effects: { created: [], modified: [], deleted: listedDeletes(real, inspected.counted) },
  };
}

export async function deleteOp(op: DeleteOp, real: string, blobs: BlobStore): Promise<FsOpResult> {
  const prepared = await prepareDelete(op, real, blobs);
  if (!prepared.ok) return prepared;
  const stat = await lstat(real);
  await rm(real, { recursive: stat.isDirectory(), force: false });
  return prepared;
}

export async function mkdirOp(real: string): Promise<FsOpResult> {
  const existing = await statOrUndefined(real);
  if (existing !== undefined) {
    return existing.isDirectory() ? { ok: true, data: { created: false } } : failure('conflict', `已有同名的文件：${real}`, real);
  }
  await mkdir(real, { recursive: true });
  return { ok: true, data: { created: true }, effects: { created: [real], modified: [], deleted: [] } };
}
