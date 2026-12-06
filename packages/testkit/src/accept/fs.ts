// 验收的断言原语之二：目录前后快照与差异（11 第 8.1 节第 4 点，判定来源 fs）。
// “未经批准的操作确实没有发生”要靠文件系统说话，不能只看画面（立项 10.1 第 6 条）：动手前取一份快照，动手后取一份，比差异。
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface FileEntry {
  readonly kind: 'file' | 'dir' | 'symlink';
  readonly size: number;
  /** 普通文件的内容摘要（sha256 十六进制）；目录和符号链接没有。 */
  readonly sha256?: string;
  /** 符号链接指向哪里（原样，不跟进去）。 */
  readonly link?: string;
}
export type Snapshot = ReadonlyMap<string, FileEntry>
export interface SnapshotOptions {
  /** 相对根目录的路径（含其下全部内容）不进快照，用 / 分隔。 */
  readonly ignore?: readonly string[];
}
export interface Diff { readonly added: string[]; readonly removed: string[]; readonly changed: string[]; readonly empty: boolean }

function entryOf(kind: FileEntry['kind'], size: number, extra: { sha256?: string; link?: string }): FileEntry {
  return { kind, size, ...extra };
}

/** 取根目录下全部内容的快照：键是相对路径，目录也记；符号链接按链接记，不跟进去；根目录不存在算空快照。 */
export async function snapshot(root: string, options: SnapshotOptions = {}): Promise<Snapshot> {
  const ignore = new Set(options.ignore ?? []);
  const found = new Map<string, FileEntry>();
  const visit = async (rel: string): Promise<void> => {
    const abs = rel === '' ? root : path.join(root, rel);
    const names = await fs.readdir(abs).catch((error: unknown) => {
      // 预期失败：根目录还不存在，当作空快照；别的错误照常抛。
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT' && rel === '') return [];
      throw error;
    });
    for (const name of [...names].sort()) {
      const child = rel === '' ? name : `${rel}/${name}`;
      if (ignore.has(child)) continue;
      const stat = await fs.lstat(path.join(root, child));
      if (stat.isSymbolicLink()) {
        found.set(child, entryOf('symlink', stat.size, { link: await fs.readlink(path.join(root, child)) }));
      } else if (stat.isDirectory()) {
        found.set(child, entryOf('dir', 0, {}));
        await visit(child);
      } else {
        const sha256 = createHash('sha256').update(await fs.readFile(path.join(root, child))).digest('hex');
        found.set(child, entryOf('file', stat.size, { sha256 }));
      }
    }
  };
  await visit('');
  return found;
}

function same(a: FileEntry, b: FileEntry): boolean {
  return a.kind === b.kind && a.size === b.size && a.sha256 === b.sha256 && a.link === b.link;
}

/** 两份快照的差异：新增、删除、内容或类型变了的路径，各自按路径排序。 */
export function diff(before: Snapshot, after: Snapshot): Diff {
  const added = [...after.keys()].filter((key) => !before.has(key)).sort();
  const removed = [...before.keys()].filter((key) => !after.has(key)).sort();
  const changed = [...before.keys()].filter((key) => {
    const [a, b] = [before.get(key), after.get(key)];
    return a !== undefined && b !== undefined && !same(a, b);
  }).sort();
  return { added, removed, changed, empty: added.length + removed.length + changed.length === 0 };
}
