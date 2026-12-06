// 工作文件夹的快照（06 第 3.4 节“文件变化”）：命令前后各取一份，交给 file-changes.ts 比。只看大小和修改时间，不读内容。
// .git/、node_modules/ 不往里走（里面动辄几万个文件）：它们各记成一项“<目录>/.”，用目录自己的修改时间，里面直接增删文件时会变；
// 比较时落进只计数的那一类，所以结果标“不完整”，与文档一致（只计数的目录不列项）。符号链接按链接本身记，不跟进去。
import { lstat, readdir } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { COUNTED_ONLY_DIRECTORIES, type FileStamp } from './file-changes.js';

export const DEFAULT_MAX_SNAPSHOT_ENTRIES = 200_000;

export interface Snapshot {
  /** 键是相对 root 的路径，用 / 分隔。 */
  stamps: Map<string, FileStamp>;
  /** 条目数到了上限没取完：这份快照不能当全部。 */
  truncated: boolean;
}

export async function takeSnapshot(root: string, maxEntries: number = DEFAULT_MAX_SNAPSHOT_ENTRIES): Promise<Snapshot> {
  const stamps = new Map<string, FileStamp>();
  const pending: string[] = [''];
  let truncated = false;
  while (pending.length > 0) {
    const relative = pending.pop() ?? '';
    let entries;
    try {
      entries = await readdir(join(root, relative), { withFileTypes: true });
    } catch {
      // 预期失败：命令运行中目录被删了或读不了；这一层当作没有，对不上的部分会在比较里体现成删除或新建
      continue;
    }
    for (const entry of entries) {
      const name = relative === '' ? entry.name : `${relative}${sep}${entry.name}`;
      const key = sep === '/' ? name : name.split(sep).join('/');
      const isDirectory = entry.isDirectory();
      if (!isDirectory && !entry.isFile() && !entry.isSymbolicLink()) continue;
      if (stamps.size >= maxEntries) { truncated = true; return { stamps, truncated }; }
      if (isDirectory && !COUNTED_ONLY_DIRECTORIES.has(entry.name)) { pending.push(name); continue; }
      try {
        const stat = await lstat(join(root, name));
        stamps.set(isDirectory ? `${key}/.` : key, { size: isDirectory ? 0 : stat.size, mtimeMs: stat.mtimeMs });
      } catch {
        // 预期失败：刚列出来就被删了，这一项当作没有
        continue;
      }
    }
  }
  return { stamps, truncated };
}
