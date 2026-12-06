// ST-0.5 的磁盘检索器（10 第 11 节 ST-0.5；SR-45；11 第 5.4 节“搜索时只输出文件名”）。
// 只回答一个问题：“这些字符串出现在哪些文件里”。结果里只有路径、标签（loginCode/utf8 这样，不含值）和计数，
// 不输出、不保存任何文件内容，也不输出被检索的值。
import { constants as fsConstants, promises as fsp, type Dirent } from 'node:fs';
import path from 'node:path';

const MIN_NEEDLE_LENGTH = 8;
const DEFAULT_CHUNK = 1 << 20;
const DEFAULT_MAX_FILE_BYTES = 2 ** 31;
const DEFAULT_CONCURRENCY = 8;

export interface NeedleSpec { label: string; value: string }
export interface Needle { label: string; bytes: Buffer }

/**
 * 把要找的值展开成各种编码的字节串，标签是 `<名字>/<编码>`：
 * utf8 明文；utf16le（Chromium 的部分存储）；base64@0、@1、@2——值被整个编成 base64 嵌在别的数据里时，
 * 三种字节对齐下编出来的样子各不相同，只取不受前后字节影响的那一段。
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

/** 在一个文件里找各个值，只返回命中的标签。读块之间留出最长值减一个字节的重叠，跨块边界的也找得到。O_NONBLOCK：路径被换成管道也不会卡住。 */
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
  /** 毫秒时间戳。给了就只读“修改时间或创建时间不早于它”的文件：实验开始之前就没动过的文件不可能含有之后才生成的随机值。 */
  since?: number;
  /** 不进入的路径（整棵子树）。 */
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
