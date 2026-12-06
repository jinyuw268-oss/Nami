// 读 git 暂存区（11 第 3.2 节 check:commit）。git 的环境变量（尤其 GIT_INDEX_FILE）原样继承：
// git commit -- <路径> 时钩子里的“暂存区”是 git 建的临时索引，只有继承了它才读到这次要提交的东西。
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { git, isExecFailure } from './files.js';

export interface StagedChange {
  path: string;
  status: 'A' | 'M' | 'D';   // 改类型（T）、未合并（U）按修改算
  mode: string;              // 新的文件模式，删除时是 000000
  oid: string;               // 新内容的标识，删除时全是 0
  added: number;
  removed: number;           // 二进制文件的增删行数记 0
  binary: boolean;
}

function hasHead(root: string): boolean {
  try {
    git(root, ['rev-parse', '--verify', '-q', 'HEAD']);
    return true;
  } catch (error) {
    // 预期失败：还没有第一个提交，rev-parse 退出码为 1；别的错误重新抛出。
    if (isExecFailure(error)) return false;
    throw error;
  }
}

function emptyTree(root: string): string {
  return execFileSync('git', ['hash-object', '-t', 'tree', '--stdin'], { cwd: root, encoding: 'utf8', input: '' }).trim();
}

// 改名按“删旧的、加新的”算（--no-renames），这样“改既有测试”不会被改名藏起来。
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

// 暂存区里这份新内容的 SHA-256；验证摘要是按工作树文件算的，这里取的是真正要提交的那一份。
export function stagedSha256(root: string, change: StagedChange): string {
  const blob = execFileSync('git', ['cat-file', 'blob', change.oid], { cwd: root, maxBuffer: 256 * 1024 * 1024 });
  return createHash('sha256').update(blob).digest('hex');
}

// git 自己在生成提交（合并、回退、拣选）：说明由 git 写，变动是别人已经验证过的，只查路径。
export function gitInProgress(root: string): 'merge' | 'revert' | 'cherry-pick' | undefined {
  const markers = [['merge', 'MERGE_HEAD'], ['revert', 'REVERT_HEAD'], ['cherry-pick', 'CHERRY_PICK_HEAD']] as const;
  for (const [kind, file] of markers) {
    if (fs.existsSync(path.resolve(root, git(root, ['rev-parse', '--git-path', file]).trim()))) return kind;
  }
  return undefined;
}
