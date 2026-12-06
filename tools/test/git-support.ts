// tools For your own test: out/tmp/One-time down.git Warehouse (Charlie)CR-15 (i) Identity and configuration of all environmental variables,
// Do not read user global configuration, do not run git config So the hooks in the warehouse, the signatures, the default branch are not affected by the machine.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { makeTempDir, writeFiles } from './support.js';

export type FileMap = Readonly<Record<string, string | Uint8Array>>;

export function gitEnv(home: string): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of ['GIT_INDEX_FILE', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_PREFIX', 'GIT_OBJECT_DIRECTORY', 'GIT_COMMON_DIR']) delete env[key];
  return {
    ...env,
    GIT_CONFIG_GLOBAL: path.join(home, 'no-global-config'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.test', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.test',
  };
}

export function git(dir: string, args: readonly string[], options: { input?: string; env?: NodeJS.ProcessEnv } = {}): string {
  return execFileSync('git', [...args], { cwd: dir, encoding: 'utf8', input: options.input ?? '', env: options.env ?? gitEnv(dir), stdio: ['pipe', 'pipe', 'pipe'] });
}

// Build a warehouse. Put it in.files Make it initial.
export function makeRepo(label: string, files: FileMap = { 'README.md': 'x\n' }): string {
  const dir = makeTempDir(label);
  git(dir, ['init', '-q', '-b', 'main']);
  writeFiles(dir, files);
  git(dir, ['add', '--', ...Object.keys(files)]);
  git(dir, ['commit', '-q', '-m', 'init']);
  return dir;
}

// Suspended changes: String or bytes are written and add, null is deleted and add.
export function stage(dir: string, changes: Readonly<Record<string, string | Uint8Array | null>>): void {
  for (const [file, content] of Object.entries(changes)) {
    if (content === null) {
      git(dir, ['rm', '-q', '--', file]);
    } else {
      writeFiles(dir, { [file]: content });
      git(dir, ['add', '--', file]);
    }
  }
}
