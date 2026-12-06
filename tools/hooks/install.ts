// npm run hooks:install（11 第 10.3 节）：包一层 tools/hooks/install.sh，把 pre-commit、commit-msg 复制进 git 的钩子目录。
// 复制，不用 git config core.hooksPath（本机规则禁止运行 git config）。install.sh 按它自己所在的仓库安装，
// 钩子目录由 git rev-parse --git-path hooks 给出，各工作树共用；别人的同名钩子不覆盖。
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { repoRoot } from '../check/lib/files.js';

export function installHooks(root: string = repoRoot, stdio: 'inherit' | 'pipe' = 'inherit'): { status: number; output: string } {
  const result = spawnSync('sh', [path.join(root, 'tools', 'hooks', 'install.sh')], { cwd: root, encoding: 'utf8', stdio: stdio === 'inherit' ? 'inherit' : 'pipe' });
  if (result.error !== undefined) throw result.error;
  return { status: result.status ?? 1, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

if (import.meta.main) process.exitCode = installHooks().status;
