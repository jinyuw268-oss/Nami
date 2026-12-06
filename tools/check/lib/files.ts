// 检查脚本共用：列出要查的文件（11 第 3.1 节）。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Selection } from './options.js';

// 编译后本文件在 tools/dist/check/lib/，往上四层是仓库根。
export const repoRoot: string = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

// 所有检查都不查的两处：阶段 0 的实验（12 D-05）和检查自己的样例（故意写错的）。
export const NOT_CHECKED: readonly string[] = ['tools/experiments/', 'tools/check/fixtures/'];

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'dist-web', 'out', '.build', 'DerivedData']);
const SKIP_NAMES = new Set(['.DS_Store']);
const BINARY_EXT = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'icns', 'bmp', 'tif', 'tiff', 'pdf', 'zip', 'gz', 'tgz', 'xz', 'bz2', '7z',
  'dmg', 'woff', 'woff2', 'ttf', 'otf', 'eot', 'mp3', 'mp4', 'mov', 'wav', 'm4a', 'sqlite', 'db', 'wasm', 'node', 'dylib',
  'so', 'a', 'o', 'jar', 'class', 'keychain', 'p12',
]);

export function underAny(file: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => file.startsWith(prefix));
}

export function git(root: string, args: readonly string[]): string {
  return execFileSync('git', [...args], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

function splitNul(out: string): string[] {
  return out.split('\0').filter((item) => item.length > 0);
}

export function isExecFailure(error: unknown): boolean {
  return error instanceof Error && 'status' in error && typeof error.status === 'number';
}

function isGitTop(root: string): boolean {
  let top: string;
  try {
    top = git(root, ['rev-parse', '--show-toplevel']).trim();
  } catch (error) {
    // 预期失败：root 不在 git 仓库里，改为直接遍历。
    if (isExecFailure(error)) return false;
    throw error;
  }
  return fs.realpathSync(top) === fs.realpathSync(root);
}

function isRegularFile(root: string, file: string): boolean {
  return fs.lstatSync(path.join(root, file), { throwIfNoEntry: false })?.isFile() === true;
}

function walk(root: string): string[] {
  const found: string[] = [];
  const visit = (rel: string): void => {
    for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      if (SKIP_NAMES.has(entry.name)) continue;
      const child = rel === '' ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory() && !SKIP_DIRS.has(entry.name)) visit(child);
      else if (entry.isFile()) found.push(child);
    }
  };
  visit('');
  return found;
}

function finish(root: string, files: Iterable<string>, excluded: readonly string[] = NOT_CHECKED): string[] {
  const kept = new Set<string>();
  for (const file of files) {
    if (!underAny(file, excluded) && isRegularFile(root, file)) kept.add(file);
  }
  return [...kept].sort();
}

// git 跟踪的和没被忽略的新文件，不做任何排除（verify 的摘要用，11 第 1.3 节）。
export function listGitFiles(root: string): string[] {
  return finish(root, splitNul(git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'])), []);
}

// 仓库根：git 跟踪的和没被忽略的新文件；别的目录（样例、临时目录）：直接遍历。
export function listFiles(root: string): string[] {
  if (isGitTop(root)) return listGitFiles(root).filter((file) => !underAny(file, NOT_CHECKED));
  return finish(root, walk(root));
}

function toRelative(root: string, file: string): string {
  const rel = path.isAbsolute(file) ? path.relative(root, file) : file;
  return path.posix.normalize(rel.split(path.sep).join('/'));
}

// --files、--staged、--changed 选出的文件；all 时为 undefined。删除了的文件不算。
export function selectFiles(root: string, selection: Selection): string[] | undefined {
  switch (selection.kind) {
    case 'all':
      return undefined;
    case 'files':
      return finish(root, selection.files.map((file) => toRelative(root, file)));
    case 'staged':
      return finish(root, splitNul(git(root, ['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR'])));
    case 'changed':
      return finish(root, [
        ...splitNul(git(root, ['diff', '--name-only', '-z', '--diff-filter=ACMR', 'HEAD'])),
        ...splitNul(git(root, ['ls-files', '-z', '--others', '--exclude-standard'])),
      ]);
  }
}

export function isBinary(file: string, bytes: Uint8Array): boolean {
  const dot = file.lastIndexOf('.');
  if (dot >= 0 && BINARY_EXT.has(file.slice(dot + 1).toLowerCase())) return true;
  return bytes.subarray(0, 8000).includes(0);
}

export function lineColAt(text: string, index: number): { line: number; col: number } {
  let line = 1;
  let lineStart = 0;
  for (let i = text.indexOf('\n'); i >= 0 && i < index; i = text.indexOf('\n', i + 1)) {
    line += 1;
    lineStart = i + 1;
  }
  return { line, col: index - lineStart + 1 };
}
