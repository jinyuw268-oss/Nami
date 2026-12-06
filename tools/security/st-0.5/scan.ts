// ST-0.5 Disk Retrieval (10 § 11)ST-0.5; SR-45 11 Section 5.4 "Exports only filenames when searching".
// Just one question: "Where are these strings in?" The result is only a path, a label.loginCode/utf8 So, without value) and counting,
// Do not output, do not save any file contents, and do not output the value to be retrieved.
import { constants as fsConstants, promises as fsp, type Dirent } from 'node:fs';
import path from 'node:path';

const MIN_NEEDLE_LENGTH = 8;
const DEFAULT_CHUNK = 1 << 20;
const DEFAULT_MAX_FILE_BYTES = 2 ** 31;
const DEFAULT_CONCURRENCY = 8;

export interface NeedleSpec { label: string; value: string }
export interface Needle { label: string; bytes: Buffer }

/**
 * Expand the value to be found into a series of bytes with the label `name'/ `coding':
 * utf8 Express; utf16le (Chromium; and base64@0, @1, @2 -- Value is compiled as a whole base64 The first step is to create a new environment for the people of the world.
 * Three bytes are all in one way or another, except for the one that is not affected by the bytes.
 */
export function buildNeedles(items: readonly NeedleSpec[]): Needle[] {
  const needles: Needle[] = [];
  for (const { label, value } of items) {
    if (value.length < MIN_NEEDLE_LENGTH) throw new Error(`检索值 ${label} 太短（至少 ${MIN_NEEDLE_LENGTH} 个字符），会到处命中`);
    needles.push({ label: `${label}/utf8`, bytes: Buffer.from(value, 'utf8') }, { label: `${label}/utf16le`, bytes: Buffer.from(value, 'utf16le') });
    const raw = Buffer.from(value, 'utf8');
    for (const pad of [0, 1, 2]) {
      const encoded = Buffer.concat([Buffer.alloc(pad, 0x41), raw]).toString('base64');
      const front = [0, 2, 3][pad] ?? 0;
      const stableEnd = Math.floor((pad + raw.length) / 3) * 4;
      needles.push({ label: `${label}/base64@${pad}`, bytes: Buffer.from(encoded.slice(front, stableEnd), 'latin1') });
    }
  }
  return needles;
}

/** In a file, find values, return only the hit tags. The maximum value between reading blocks is less than one byte overlap, and those who cross the boundary can be found.O_NONBLOCK: The path is changed to a pipe and it won't hold.*/
export async function scanFile(file: string, needles: readonly Needle[], chunkSize: number = DEFAULT_CHUNK): Promise<{ found: Set<string>; bytes: number }> {
  const found = new Set<string>();
  const overlap = Math.max(0, ...needles.map((needle) => needle.bytes.length)) - 1;
  const buffer = Buffer.allocUnsafe(overlap + chunkSize);
  const handle = await fsp.open(file, fsConstants.O_RDONLY | fsConstants.O_NONBLOCK);
  let total = 0;
  try {
    let carry = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, carry, chunkSize, total);
      if (bytesRead === 0) break;
      total += bytesRead;
      const end = carry + bytesRead;
      const view = buffer.subarray(0, end);
      for (const needle of needles) if (!found.has(needle.label) && view.indexOf(needle.bytes) !== -1) found.add(needle.label);
      const keep = Math.min(overlap, end);
      buffer.copy(buffer, 0, end - keep, end);
      carry = keep;
    }
  } finally {
    await handle.close();
  }
  return { found, bytes: total };
}

export interface RootStats {
  exists: boolean;
  dirsSeen: number;
  dirsDenied: number;
  filesSeen: number;
  filesRead: number;
  bytesRead: number;
  symlinksSkipped: number;
  specialSkipped: number;
  skippedLarge: number;
  errors: Record<string, number>;
}
export interface Hit { path: string; labels: string[] }
export interface ScanResult { roots: Record<string, RootStats>; hits: Hit[] }
export interface ScanOptions {
  roots: readonly string[];
  needles: readonly Needle[];
  /** milliseconds of time. Gives a file that reads "modification time or creation time before it": a file that didn't move before the experiment started cannot contain random values that were created after.*/
  since?: number;
  /** The path that doesn't enter.*/
  exclude?: readonly string[];
  maxFileBytes?: number;
  chunkSize?: number;
  concurrency?: number;
}

function newStats(): RootStats {
  return { exists: true, dirsSeen: 0, dirsDenied: 0, filesSeen: 0, filesRead: 0, bytesRead: 0, symlinksSkipped: 0, specialSkipped: 0, skippedLarge: 0, errors: {} };
}

function codeOf(error: unknown): string {
  return error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : 'UNKNOWN';
}

function limiter(max: number): <T>(job: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(job: () => Promise<T>): Promise<T> => {
    while (active >= max) await new Promise<void>((resolve) => waiting.push(resolve));
    active += 1;
    try {
      return await job();
    } finally {
      active -= 1;
      waiting.shift()?.();
    }
  };
}

export async function scanTree(options: ScanOptions): Promise<ScanResult> {
  const { needles, since } = options;
  const chunkSize = options.chunkSize ?? DEFAULT_CHUNK;
  const maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
  const limit = limiter(options.concurrency ?? DEFAULT_CONCURRENCY);
  const excluded = (options.exclude ?? []).map((entry) => path.resolve(entry));
  const isExcluded = (target: string): boolean => excluded.some((entry) => target === entry || target.startsWith(`${entry}${path.sep}`));
  const hitMap = new Map<string, string[]>();
  const result: ScanResult = { roots: {}, hits: [] };
  const bump = (stats: RootStats, code: string): void => void (stats.errors[code] = (stats.errors[code] ?? 0) + 1);

  async function handleFile(file: string, stats: RootStats): Promise<void> {
    stats.filesSeen += 1;
    let size: number;
    try {
      const info = await limit(() => fsp.lstat(file));
      if (!info.isFile()) {
        stats.specialSkipped += 1;
        return;
      }
      if (since !== undefined && Math.max(info.mtimeMs, info.birthtimeMs) < since) return;
      size = info.size;
    } catch (error) {
      bump(stats, codeOf(error));
      return;
    }
    if (size > maxFileBytes) {
      stats.skippedLarge += 1;
      return;
    }
    try {
      const { found, bytes } = await limit(() => scanFile(file, needles, chunkSize));
      stats.filesRead += 1;
      stats.bytesRead += bytes;
      if (found.size > 0) hitMap.set(file, [...found].sort());
    } catch (error) {
      bump(stats, codeOf(error));
    }
  }

  async function walk(dir: string, stats: RootStats): Promise<void> {
    let entries: Dirent[];
    try {
      entries = await limit(() => fsp.readdir(dir, { withFileTypes: true }));
    } catch (error) {
      stats.dirsDenied += 1;
      bump(stats, codeOf(error));
      return;
    }
    stats.dirsSeen += 1;
    const jobs: Promise<void>[] = [];
    for (const entry of entries) {
      const target = path.join(dir, entry.name);
      if (isExcluded(target)) continue;
      if (entry.isSymbolicLink()) stats.symlinksSkipped += 1;
      else if (entry.isDirectory()) jobs.push(walk(target, stats));
      else if (entry.isFile()) jobs.push(handleFile(target, stats));
      else stats.specialSkipped += 1;
    }
    await Promise.all(jobs);
  }

  for (const root of options.roots) {
    const stats = newStats();
    result.roots[root] = stats;
    let info;
    try {
      info = await fsp.lstat(root);
    } catch (error) {
      stats.exists = false;
      bump(stats, codeOf(error));
      continue;
    }
    if (isExcluded(path.resolve(root))) continue;
    if (info.isDirectory()) await walk(root, stats);
    else await handleFile(root, stats);
  }
  result.hits = [...hitMap.entries()].map(([file, labels]) => ({ path: file, labels })).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return result;
}
