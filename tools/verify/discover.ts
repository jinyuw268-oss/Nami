// 按目录发现（分工计划 3.3 第 2 条）：检查是 tools/check/ 下的每个 <名>.ts；测试是每个工作区包 test/ 下的 *.test.ts，
// 只跑源文件还在的编译产物；改动落在哪些包。后来的线加检查、加测试都不用改这里。
import fs from 'node:fs';
import path from 'node:path';
import { listWorkspaces } from '../check/lib/workspace.js';

// verify 第 1 步的三个检查；check 与第 3 步都不含的五个（11 第 1.3 节第 3 步；trace 在第 6 步单独跑）。
export const STEP1_CHECKS: readonly string[] = ['toolchain', 'text', 'tsconfig'];
export const NOT_IN_CHECK: readonly string[] = ['trace', 'commit', 'release', 'rename', 'diffscope'];

// 11 第 8.2 节 AcceptanceItem.needs 的取值。
export const NEEDS: readonly string[] = ['real_model', 'macos_permission', 'phone', 'network_cut', 'user_eyes', 'paid_account', 'second_machine', 'admin_password'];

export interface TestFile { pkgDir: string; source: string; compiled: string; needs: string[] }

const TEST_SOURCE = /\.test\.(?:ts|tsx|mts)$/;
const ROOT_BUILD_CONFIG = new Set(['package.json', 'package-lock.json', 'tsconfig.json', 'tsconfig.base.json']);

export function discoverChecks(root: string): string[] {
  const dir = path.join(root, 'tools', 'check');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts'))
    .map((entry) => entry.name.slice(0, -'.ts'.length))
    .sort();
}

// 测试文件顶层的 export const needs = [...]（11 第 1.3 节）；读编译产物，不执行它。
export function readNeeds(text: string): string[] {
  const list = /^export const needs\s*=\s*\[([^\]]*)\]/m.exec(text)?.[1];
  return list === undefined ? [] : [...list.matchAll(/'([^']*)'|"([^"]*)"/g)].map((m) => m[1] ?? m[2] ?? '');
}

export function discoverTests(root: string, pkgDirs?: readonly string[]): { files: TestFile[]; missing: string[] } {
  const files: TestFile[] = [];
  const missing: string[] = [];
  for (const pkg of listWorkspaces(root)) {
    if (pkgDirs !== undefined && !pkgDirs.includes(pkg.dir)) continue;
    const testDir = path.join(root, pkg.dir, 'test');
    if (!fs.existsSync(testDir)) continue;
    const sources = fs.readdirSync(testDir, { recursive: true, encoding: 'utf8' })
      .map((rel) => rel.split(path.sep).join('/'))
      .filter((rel) => TEST_SOURCE.test(rel) && fs.statSync(path.join(testDir, rel)).isFile())
      .sort();
    for (const rel of sources) {
      const source = `${pkg.dir}/test/${rel}`;
      const compiled = `${pkg.dir}/dist/test/${rel.replace(/\.tsx?$/, '.js').replace(/\.mts$/, '.mjs')}`;
      if (!fs.existsSync(path.join(root, compiled))) missing.push(source);
      else files.push({ pkgDir: pkg.dir, source, compiled, needs: readNeeds(fs.readFileSync(path.join(root, compiled), 'utf8')) });
    }
  }
  files.sort((a, b) => (a.compiled < b.compiled ? -1 : a.compiled > b.compiled ? 1 : 0));
  return { files, missing };
}

// 改动所在的工作区包；根目录的构建配置一改，就当全部包都受影响。
export function changedPackages(root: string, changed: readonly string[]): { all: boolean; dirs: string[] } {
  const dirs = listWorkspaces(root).map((pkg) => pkg.dir);
  const hit = new Set<string>();
  for (const file of changed) {
    if (ROOT_BUILD_CONFIG.has(file)) return { all: true, dirs: [] };
    const dir = dirs.find((candidate) => file.startsWith(`${candidate}/`));
    if (dir !== undefined) hit.add(dir);
  }
  return { all: false, dirs: [...hit].sort() };
}
