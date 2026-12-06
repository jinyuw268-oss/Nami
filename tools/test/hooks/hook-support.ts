// The hook test: out/tmp/One-time down.git Warehouse, put tools/hooks/Load it in itself.git/hooks/"Present it before loading, not the real warehouse."
// PATH Let's take a break.npm Write down the call and use it for real.git commit Run hooks. Don't touch real stores.git/hooks/.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../../check/lib/files.js';
import { git, gitEnv, makeRepo } from '../git-support.js';

export interface HookRepo { root: string; log: string; env: NodeJS.ProcessEnv }

const FAKE_NPM = `#!/bin/sh
{
  echo "args: $*"
  echo "cwd: $(pwd)"
  echo "index: \${GIT_INDEX_FILE:-unset}"
} >> "\${FAKE_NPM_LOG}"
case "$*" in
  *check:fast*) exit "\${FAKE_NPM_FAST:-0}" ;;
  *--message*) exit "\${FAKE_NPM_MESSAGE:-0}" ;;
  *check:commit*) exit "\${FAKE_NPM_COMMIT:-0}" ;;
esac
exit 0
`;

// PATH The directory with the executive file.
export function dirOf(name: string): string {
  const found = (process.env['PATH'] ?? '').split(path.delimiter).find((dir) => dir !== '' && fs.existsSync(path.join(dir, name)));
  if (found === undefined) throw new Error(`PATH 里找不到 ${name}`);
  return found;
}

export function hooksDirOf(root: string): string {
  return path.resolve(root, git(root, ['rev-parse', '--git-path', 'hooks']).trim());
}

// Confirm before installation hooks The catalogue is in this one-off warehouse: install.sh Installed by the warehouse where the script is located,
// If this isn't an independent warehouse, it'll be loaded out in the real warehouse.
export function assertOwnHooksDir(root: string): void {
  if (!hooksDirOf(root).startsWith(`${root}${path.sep}`)) throw new Error(`${root} 的 hooks 目录不在它自己里面，不安装`);
}

export function copyHooks(root: string): void {
  fs.cpSync(path.join(repoRoot, 'tools', 'hooks'), path.join(root, 'tools', 'hooks'), { recursive: true });
}

export function hookRepo(label: string, options: { dependencies?: boolean } = {}): HookRepo {
  const root = makeRepo(label);
  copyHooks(root);
  assertOwnHooksDir(root);
  execFileSync('sh', [path.join(root, 'tools', 'hooks', 'install.sh')], { cwd: root, env: gitEnv(root), stdio: 'pipe' });
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'npm'), FAKE_NPM, { mode: 0o755 });
  if (options.dependencies !== false) fs.mkdirSync(path.join(root, 'node_modules', 'typescript'), { recursive: true });
  const log = path.join(root, 'npm.log');
  return { root, log, env: { ...gitEnv(root), PATH: `${bin}${path.delimiter}${process.env['PATH'] ?? ''}`, FAKE_NPM_LOG: log } };
}

// The fake hook.npm Call: One at a time {args, cwd, index }.
export function npmCalls(repo: HookRepo): { args: string; cwd: string; index: string }[] {
  if (!fs.existsSync(repo.log)) return [];
  const lines = fs.readFileSync(repo.log, 'utf8').split('\n').filter((line) => line !== '');
  const calls: { args: string; cwd: string; index: string }[] = [];
  for (let i = 0; i + 2 < lines.length; i += 3) {
    calls.push({ args: (lines[i] ?? '').replace(/^args: /, ''), cwd: (lines[i + 1] ?? '').replace(/^cwd: /, ''), index: (lines[i + 2] ?? '').replace(/^index: /, '') });
  }
  return calls;
}

// Submit as Lines: git commit -F - -- <Path>,Description from standard input to.No error.,Return exit code and output.
export function tryCommit(repo: HookRepo, message: string, paths: readonly string[], extraEnv: NodeJS.ProcessEnv = {}, cwd: string = repo.root): { status: number | null; stderr: string } {
  const result = spawnSync('git', ['commit', '-q', '-F', '-', '--', ...paths], { cwd, env: { ...repo.env, ...extraEnv }, input: message, encoding: 'utf8' });
  return { status: result.status, stderr: result.stderr };
}

export function commitCount(root: string): number {
  return Number(git(root, ['rev-list', '--count', 'HEAD']).trim());
}

export const GOOD_MESSAGE = ['P1-03: 钩子测试用的说明', '', '为什么：测一测。', '验证：没有真的验证', '影响：无', '测试改动：无', ''].join('\n');
