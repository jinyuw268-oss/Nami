// tools 自己的测试用：在 out/tmp/ 下建一次性的 git 仓库（CR-15）。身份和配置全走环境变量，
// 不读用户的全局配置、也不运行 git config（本机规则禁止），所以仓库里的钩子、签名、默认分支都不受本机设置影响。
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

// 建仓库，把 files 做成初始提交。
export function makeRepo(label: string, files: FileMap = { 'README.md': 'x\n' }): string {
  const dir = makeTempDir(label);
  git(dir, ['init', '-q', '-b', 'main']);
  writeFiles(dir, files);
  git(dir, ['add', '--', ...Object.keys(files)]);
  git(dir, ['commit', '-q', '-m', 'init']);
  return dir;
}

// 暂存改动：字符串或字节是写入并 add，null 是删除并 add。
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
