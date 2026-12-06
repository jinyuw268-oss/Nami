// 命令运行期间的文件变化核对（06 第 3.4 节“文件变化”，V-06-15）：命令前后各取一份快照，按大小和修改时间比，
// 列出新建、修改、删除，最多 500 项；.git/、node_modules/ 里的变化只计数。这里只做比较；取快照的目录遍历与递归监视等 P1-16 接上文件系统时再写。
// 映射成 04 的 FileEffect[] 与 effectsComplete 由 P1-16 在 contracts 就位后做；移动看不出来，报成一条删除加一条新建。

import type { FileEffect } from '@product/protocol';

export interface FileStamp { size: number; mtimeMs: number }

/** 最多列出的项数（新建、修改、删除合计）。 */
export const MAX_LISTED_CHANGES = 500;

/** 只计数、不列项的目录名；路径里任何一层叫这个名字的目录都算。 */
export const COUNTED_ONLY_DIRECTORIES: ReadonlySet<string> = new Set(['.git', 'node_modules']);

export interface FileChanges {
  created: string[];
  modified: string[];
  deleted: string[];
  /** 在只计数的目录里发生变化的文件数。 */
  countedOnly: number;
  /** 超过上限没有列出的项数。 */
  omitted: number;
  /** 列表能不能当成全部：没有超上限，也没有只计数的目录里的变化。 */
  complete: boolean;
}

function inCountedOnlyDirectory(name: string): boolean {
  const segments = name.split(/[\\/]/);
  return segments.slice(0, -1).some((segment) => COUNTED_ONLY_DIRECTORIES.has(segment));
}

const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** 路径是相对工作文件夹的写法，两份快照用同一种。 */
export function diffSnapshots(before: ReadonlyMap<string, FileStamp>, after: ReadonlyMap<string, FileStamp>): FileChanges {
  const created: string[] = [];
  const modified: string[] = [];
  const deleted: string[] = [];
  let countedOnly = 0;
  for (const [name, stamp] of after) {
    const old = before.get(name);
    const kind = old === undefined ? created : old.size !== stamp.size || old.mtimeMs !== stamp.mtimeMs ? modified : undefined;
    if (kind === undefined) continue;
    if (inCountedOnlyDirectory(name)) countedOnly += 1;
    else kind.push(name);
  }
  for (const name of before.keys()) {
    if (after.has(name)) continue;
    if (inCountedOnlyDirectory(name)) countedOnly += 1;
    else deleted.push(name);
  }
  created.sort(byName); modified.sort(byName); deleted.sort(byName);
  let room = MAX_LISTED_CHANGES;
  const take = (list: string[]): string[] => { const kept = list.slice(0, room); room -= kept.length; return kept; };
  const listed = { created: take(created), modified: take(modified), deleted: take(deleted) };
  const omitted = created.length + modified.length + deleted.length - listed.created.length - listed.modified.length - listed.deleted.length;
  return { ...listed, countedOnly, omitted, complete: omitted === 0 && countedOnly === 0 };
}

/** 交给 04 的写法（06 第 3.4 节“交给 04 的写法”）：新建 create、修改 modify、删除 delete，路径换成绝对路径；只计数的目录不列项，由 complete 反映。 */
export function toFileEffects(changes: Pick<FileChanges, 'created' | 'modified' | 'deleted'>, toAbsolute: (relative: string) => string): FileEffect[] {
  return [
    ...changes.created.map((name): FileEffect => ({ op: 'create', path: toAbsolute(name) })),
    ...changes.modified.map((name): FileEffect => ({ op: 'modify', path: toAbsolute(name) })),
    ...changes.deleted.map((name): FileEffect => ({ op: 'delete', path: toAbsolute(name) })),
  ];
}
