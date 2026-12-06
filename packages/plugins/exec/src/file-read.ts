// Read-only file tool: fs_read, fs_list, fs_search The path that's coming in is already the real path.file-ops.ts I'll figure it out first.
// No cross-border judgement: system refusal when entering a sandbox (EACCES Wait till you get it.denied_by_sandbox, file-common.ts This is the code running through the file process.
import { lstat, readFile, readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { Stats } from 'node:fs';
import type { FsOp, FsOpResult } from '@product/contracts';
import { COUNTED_ONLY_DIRECTORIES } from './file-changes.js';
import { MAX_FILE_BYTES, failure, imageMime, looksBinary, sha256Hex } from './file-common.js';
import { compileGlob } from './glob.js';

export const DEFAULT_READ_LINES = 2000;
export const MAX_LINE_CHARS = 2000;
export const MAX_LIST_ITEMS = 2000;
export const DEFAULT_SEARCH_RESULTS = 100;
export const MAX_SEARCH_RESULTS = 1000;
const MAX_SEARCH_FILE_BYTES = 2 * 1024 * 1024;
const MAX_MATCH_TEXT = 500;

type ReadOp = Extract<FsOp, { op: 'read' }>;
type ListOp = Extract<FsOp, { op: 'list' }>;
type SearchOp = Extract<FsOp, { op: 'search' }>;

export async function readOp(op: ReadOp, real: string): Promise<FsOpResult> {
  const stat = await lstat(real);
  if (stat.isDirectory()) return failure('io_error', `是目录，请用 fs_list：${real}`, real);
  if (stat.size > MAX_FILE_BYTES) return failure('too_large', `文件 ${stat.size} 字节，超过 ${MAX_FILE_BYTES} 字节的上限：${real}`, real);
  const bytes = await readFile(real);
  const mime = imageMime(bytes);
  if (mime !== undefined) return { ok: true, data: { kind: 'image', mime, size: bytes.length, sha256: sha256Hex(bytes), base64: Buffer.from(bytes).toString('base64') } };
  if (looksBinary(bytes)) return failure('binary', `二进制文件，${bytes.length} 字节：${real}`, real);
  const lines = new TextDecoder().decode(bytes).split(/\r?\n/);
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  const startLine = Math.max(1, op.offset ?? 1);
  const limit = Math.max(1, op.limit ?? DEFAULT_READ_LINES);
  const slice = lines.slice(startLine - 1, startLine - 1 + limit);
  const text = slice
    .map((line, index) => `${String(startLine + index).padStart(6)}\t${line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS)}…（这一行超过 ${MAX_LINE_CHARS} 个字符，后面省略）` : line}`)
    .join('\n');
  const endLine = startLine + slice.length - 1;
  return { ok: true, data: { kind: 'text', text, startLine, endLine, totalLines: lines.length, truncated: endLine < lines.length, size: bytes.length, sha256: sha256Hex(bytes) } };
}

async function statIfPresent(target: string): Promise<Stats | undefined> {
  try {
    return await lstat(target);
  } catch {
    // Expected failure: this item was deleted during the catalogue, size and time count 0
    return undefined;
  }
}

export interface ListEntry { path: string; kind: 'file' | 'dir' | 'symlink' | 'other'; size: number; mtimeMs: number }

export async function listOp(op: ListOp, real: string): Promise<FsOpResult> {
  const root = await lstat(real);
  if (!root.isDirectory()) return failure('io_error', `不是目录：${real}`, real);
  const depth = Math.max(1, op.depth ?? 1);
  const matches = op.glob === undefined ? undefined : compileGlob(op.glob);
  const entries: ListEntry[] = [];
  let truncated = false;
  const pending: { relative: string; level: number }[] = [{ relative: '', level: 1 }];
  while (pending.length > 0 && !truncated) {
    const next = pending.shift();
    if (next === undefined) break;
    const names = (await readdir(join(real, next.relative), { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of names) {
      const relative = next.relative === '' ? entry.name : `${next.relative}/${entry.name}`;
      const kind = entry.isDirectory() ? 'dir' : entry.isSymbolicLink() ? 'symlink' : entry.isFile() ? 'file' : 'other';
      if (kind === 'dir' && next.level < depth) pending.push({ relative, level: next.level + 1 });
      if (matches !== undefined && !matches(relative)) continue;
      if (entries.length >= MAX_LIST_ITEMS) { truncated = true; break; }
      const stat = await statIfPresent(join(real, relative));
      entries.push({ path: relative, kind, size: stat?.size ?? 0, mtimeMs: stat?.mtimeMs ?? 0 });
    }
  }
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { ok: true, data: { entries, truncated } };
}

export interface SearchMatch { path: string; line: number; text: string }

export async function searchOp(op: SearchOp, real: string): Promise<FsOpResult> {
  let pattern: RegExp;
  try {
    pattern = new RegExp(op.pattern);
  } catch (error) {
    return failure('io_error', `正则不合法：${error instanceof Error ? error.message : String(error)}`);
  }
  const matches = op.glob === undefined ? undefined : compileGlob(op.glob);
  const limit = Math.min(Math.max(1, op.maxResults ?? DEFAULT_SEARCH_RESULTS), MAX_SEARCH_RESULTS);
  const results: SearchMatch[] = [];
  let truncated = false;
  const scanFile = async (absolute: string, relative: string): Promise<void> => {
    if (matches !== undefined && !matches(relative)) return;
    let bytes: Uint8Array;
    try {
      const stat = await lstat(absolute);
      if (!stat.isFile() || stat.size > MAX_SEARCH_FILE_BYTES) return;
      bytes = await readFile(absolute);
    } catch {
      // Expected failure: files are deleted or not read during search, skipping this file
      return;
    }
    if (looksBinary(bytes)) return;
    const lines = new TextDecoder().decode(bytes).split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index] ?? '';
      if (!pattern.test(line)) continue;
      if (results.length >= limit) { truncated = true; return; }
      results.push({ path: relative, line: index + 1, text: line.length > MAX_MATCH_TEXT ? `${line.slice(0, MAX_MATCH_TEXT)}…` : line });
    }
  };
  const root = await lstat(real);
  if (root.isFile()) {
    await scanFile(real, basename(real));
    return { ok: true, data: { results, truncated } };
  }
  const pending: string[] = [''];
  while (pending.length > 0 && !truncated) {
    const relativeDir = pending.shift() ?? '';
    let names;
    try {
      names = (await readdir(join(real, relativeDir), { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    } catch (error) {
      if (relativeDir === '') throw error;
      // Expected failure: unable to read subdirectories (authorities, just deleted) Skip it
      continue;
    }
    for (const entry of names) {
      const relative = relativeDir === '' ? entry.name : `${relativeDir}/${entry.name}`;
      if (entry.isDirectory()) { if (!COUNTED_ONLY_DIRECTORIES.has(entry.name)) pending.push(relative); continue; }
      if (entry.isFile()) await scanFile(join(real, relative), relative);
      if (truncated) break;
    }
  }
  return { ok: true, data: { results, truncated } };
}
