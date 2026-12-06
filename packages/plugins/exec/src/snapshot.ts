// Scatter of the working folder (06 Section 3.4 "Change of documents"): take a copy of the order before and after the order, and hand it to the file-changes.ts Compare... size and change time, not reading.
// .git/, node_modules/Not going in (tens of thousands of files): each one is written into a " < Catalogue > /..." and the directory itself is used to modify the time when the file is added or deleted directly;
// When comparing, you enter the count category, so the result mark is "incomplete" and corresponds to the document. The symbol link is written by the link itself, not followed.
import { lstat, readdir } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { COUNTED_ONLY_DIRECTORIES, type FileStamp } from './file-changes.js';

export const DEFAULT_MAX_SNAPSHOT_ENTRIES = 200_000;

export interface Snapshot {
  /** Keys are relative root, separate with /.*/
  stamps: Map<string, FileStamp>;
  /** The number of entries is not finished: this snapshot cannot be considered all.*/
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
      // Expected failure: Command running directory deleted or not readable; this layer is not considered and the missing part is shown in comparison as deleted or created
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
        // Expected failure: the list was deleted, and this one was considered not to be
        continue;
      }
    }
  }
  return { stamps, truncated };
}
