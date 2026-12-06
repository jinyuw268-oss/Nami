// The document changes during the operation of the command (06 Section 3.4 "Creature of documents", V-06-15): take a snapshot of the order before and after, by size and by time change,
// List new, modify, delete, up to 500 items;...git/, node_modules/The changes are counted. Only comparisons are made here; the directories that take snapshots go through and go back to surveillance, etc.P1-16 Write it when you connect to the file system.
// Map to 04 FileEffect[ ] with effectsComplete By P1-16 Yes.contracts Do it in position; move it, it doesn't seem, delete it and add a new one.

import type { FileEffect } from '@product/protocol';

export interface FileStamp { size: number; mtimeMs: number }

/** Maximum number of items listed (new, modified, total deleted).*/
export const MAX_LISTED_CHANGES = 500;

/** Count only, a directory name that is not listed; any one of the layers of the path is counted as a directory called that name.*/
export const COUNTED_ONLY_DIRECTORIES: ReadonlySet<string> = new Set(['.git', 'node_modules']);

export interface FileChanges {
  created: string[];
  modified: string[];
  deleted: string[];
  /** Number of files that change in only count directories.*/
  countedOnly: number;
  /** Number of items not listed above the ceiling.*/
  omitted: number;
  /** Can the list be considered complete: there are no ceilings and no only counting changes in the directory.*/
  complete: boolean;
}

function inCountedOnlyDirectory(name: string): boolean {
  const segments = name.split(/[\\/]/);
  return segments.slice(0, -1).some((segment) => COUNTED_ONLY_DIRECTORIES.has(segment));
}

const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The path is the relative work folder, both snapshots are the same.*/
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

/** Text to 04 (06 Section 3.4 "For 04): New create, Modify modify, delete delete, the path is replaced by an absolute path; only the countable directory is not listed by complete Reveal.*/
export function toFileEffects(changes: Pick<FileChanges, 'created' | 'modified' | 'deleted'>, toAbsolute: (relative: string) => string): FileEffect[] {
  return [
    ...changes.created.map((name): FileEffect => ({ op: 'create', path: toAbsolute(name) })),
    ...changes.modified.map((name): FileEffect => ({ op: 'modify', path: toAbsolute(name) })),
    ...changes.deleted.map((name): FileEffect => ({ op: 'delete', path: toAbsolute(name) })),
  ];
}
