// npm run hooks:install (11 Section 10.3): One layer tools/hooks/install.sh Take it.pre-commit, commit-msg Copy git The hook directory.
// Copy it. No.git config core.hooksPath (The rules of this machine are closed to running.)git config).install.sh It was installed at its own warehouse.
// The hook directory by git rev-parse --git-path hooks Give, work trees are shared; no other hooks are covered.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { repoRoot } from '../check/lib/files.js';

export function installHooks(root: string = repoRoot, stdio: 'inherit' | 'pipe' = 'inherit'): { status: number; output: string } {
  const result = spawnSync('sh', [path.join(root, 'tools', 'hooks', 'install.sh')], { cwd: root, encoding: 'utf8', stdio: stdio === 'inherit' ? 'inherit' : 'pipe' });
  if (result.error !== undefined) throw result.error;
  return { status: result.status ?? 1, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

if (import.meta.main) process.exitCode = installHooks().status;
