// Read it.git Retention area (11 § 3.2)check:commit).git environment variables (especially)GIT_INDEX_FILE (b) Inheritance:
// git commit- The "retention zone" in the hook is...git The temporary index, which only succeeds to the submission.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { git, isExecFailure } from './files.js';

export interface StagedChange {
  path: string;
  status: 'A' | 'M' | 'D';   // Retype (%1)T) not merged ( )U) By modification
  mode: string;              // New file mode, at 100.000
  oid: string;               // New content identifiers, all 0 when deleted
  added: number;
  removed: number;           // Adds to or deletes from binary files 0
  binary: boolean;
}

function hasHead(root: string): boolean {
  try {
    git(root, ['rev-parse', '--verify', '-q', 'HEAD']);
    return true;
  } catch (error) {
    // The following is a list of the most recent reports of the country's failure: rev-parse Exit code 1; other errors are re-spat.
    if (isExecFailure(error)) return false;
    throw error;
  }
}

function emptyTree(root: string): string {
  return execFileSync('git', ['hash-object', '-t', 'tree', '--stdin'], { cwd: root, encoding: 'utf8', input: '' }).trim();
}

// Change name by "Deleted, Add a New" (--no-renames This "reform test" won't be hidden.
export function readStaged(root: string): StagedChange[] {
  const against = hasHead(root) ? 'HEAD' : emptyTree(root);
  const flags = ['diff', '--cached', '--no-renames', '--no-ext-diff', '--no-textconv', '-z'];
  const stats = new Map<string, { added: number; removed: number; binary: boolean }>();
  for (const record of git(root, [...flags, '--numstat', against]).split('\0')) {
    const match = /^(\S+)\t(\S+)\t([\s\S]+)$/.exec(record);
    if (match === null) continue;
    const binary = match[1] === '-';
    stats.set(match[3] ?? '', { added: binary ? 0 : Number(match[1]), removed: binary ? 0 : Number(match[2]), binary });
  }
  const tokens = git(root, [...flags, '--raw', against]).split('\0');
  const changes: StagedChange[] = [];
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const [, mode = '', , oid = '', letter = ''] = (tokens[i] ?? '').replace(/^:/, '').split(' ');
    const file = tokens[i + 1] ?? '';
    const stat = stats.get(file) ?? { added: 0, removed: 0, binary: false };
    changes.push({ path: file, status: letter.startsWith('A') ? 'A' : letter.startsWith('D') ? 'D' : 'M', mode, oid, ...stat });
  }
  return changes;
}

// This new piece of stuff in the temporary storage area.SHA-256; the validation summary is based on the work tree file, and here is the actual submission.
export function stagedSha256(root: string, change: StagedChange): string {
  const blob = execFileSync('git', ['cat-file', 'blob', change.oid], { cwd: root, maxBuffer: 256 * 1024 * 1024 });
  return createHash('sha256').update(blob).digest('hex');
}

// git Self-generated submission (merger, retreat, selection): Description of the git Write, the change has been verified, only the path.
export function gitInProgress(root: string): 'merge' | 'revert' | 'cherry-pick' | undefined {
  const markers = [['merge', 'MERGE_HEAD'], ['revert', 'REVERT_HEAD'], ['cherry-pick', 'CHERRY_PICK_HEAD']] as const;
  for (const [kind, file] of markers) {
    if (fs.existsSync(path.resolve(root, git(root, ['rev-parse', '--git-path', file]).trim()))) return kind;
  }
  return undefined;
}
