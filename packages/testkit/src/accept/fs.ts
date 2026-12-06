// Acceptance assertion in original language II: pre- and post-catalogue snapshots and discrepancies (11 Section 8.1 Point 4, source determination)fs).
// "Unauthorized operations did not happen" to speak on file systems, not just the image (line 10.1, rule 6): take a snapshot before doing it, take a picture after doing it, compared to the difference.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface FileEntry {
  readonly kind: 'file' | 'dir' | 'symlink';
  readonly size: number;
  /** Summary of contents of general documents (in thousands of United States dollars)sha256 Hexadecimal; directory and symbol link not available.*/
  readonly sha256?: string;
  /** The symbol link points to where.*/
  readonly link?: string;
}
export type Snapshot = ReadonlyMap<string, FileEntry>
export interface SnapshotOptions {
  /** The path (with all the contents below) to the relative root directory does not fit in the snapshot, using / separating.*/
  readonly ignore?: readonly string[];
}
export interface Diff { readonly added: string[]; readonly removed: string[]; readonly changed: string[]; readonly empty: boolean }

function entryOf(kind: FileEntry['kind'], size: number, extra: { sha256?: string; link?: string }): FileEntry {
  return { kind, size, ...extra };
}

/** Snapshot of all contents in root directory: The key is relative path and the directory is also marked; the symbol link is linked to the link and is not followed; the root directory does not have a blank snapshot.*/
export async function snapshot(root: string, options: SnapshotOptions = {}): Promise<Snapshot> {
  const ignore = new Set(options.ignore ?? []);
  const found = new Map<string, FileEntry>();
  const visit = async (rel: string): Promise<void> => {
    const abs = rel === '' ? root : path.join(root, rel);
    const names = await fs.readdir(abs).catch((error: unknown) => {
      // Expected failure: the root directory does not exist as an empty snapshot; other mistakes are thrown.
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

/** Two contrasts: new, deleted, changed paths for content or type, each sorted by path.*/
export function diff(before: Snapshot, after: Snapshot): Diff {
  const added = [...after.keys()].filter((key) => !before.has(key)).sort();
  const removed = [...before.keys()].filter((key) => !after.has(key)).sort();
  const changed = [...before.keys()].filter((key) => {
    const [a, b] = [before.get(key), after.get(key)];
    return a !== undefined && b !== undefined && !same(a, b);
  }).sort();
  return { added, removed, changed, empty: added.length + removed.length + changed.length === 0 };
}
