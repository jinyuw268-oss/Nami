// Clear the current working tree out/tmp entries in excess of 24 hours. Read only the time and process work directory of the directory item, without reading the contents of the entry.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from './check/lib/files.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function mainRoot(): string {
  const shown = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: repoRoot, encoding: 'utf8' }).trim();
  return path.resolve(shown, '..');
}

function busy(root: string): Set<string> {
  let text = '';
  try {
    text = execFileSync('lsof', ['-nP', '-a', '-d', 'cwd', '-Fn'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'status' in error ? Number(error.status) : 1;
    const stdout = typeof error === 'object' && error !== null && 'stdout' in error ? String(error.stdout) : '';
    // Expected failure: when no match lsof Exit with 1; other failures indicate that the occupation is unknown and cannot be deleted
    if (code !== 1) throw error;
    text = stdout;
  }
  const found = new Set<string>();
  for (const line of text.split('\n')) {
    if (!line.startsWith('n')) continue;
    const dir = path.resolve(line.slice(1));
    if (dir === root || dir.startsWith(`${root}${path.sep}`)) found.add(dir);
  }
  return found;
}

function main(): void {
  const worktree = repoRoot;
  const main = mainRoot();
  if (path.resolve(worktree) === path.resolve(main)) throw new Error(`主工作树 ${main} 不许清理 out/tmp`);
  const root = path.join(worktree, 'out', 'tmp');
  const now = Date.now();
  const used = busy(root);
  let removed = 0;
  let kept = 0;
  if (fs.existsSync(root)) {
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      const target = path.join(root, entry.name);
      if (fs.statSync(target).mtimeMs > now - DAY_MS) { kept += 1; continue; }
      const real = fs.realpathSync(target);
      const held = [...used].some((dir) => dir === real || dir.startsWith(`${real}${path.sep}`));
      if (held) { kept += 1; continue; }
      fs.rmSync(target, { recursive: true, force: true });
      removed += 1;
    }
  }
  process.stdout.write(`tmp-prune removed=${removed} kept=${kept} root=${root}\n`);
}

if (import.meta.main) main();
