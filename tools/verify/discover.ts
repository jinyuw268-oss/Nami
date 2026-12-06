// Catalogue finding (Strategic division of labour plan 3.3 Article 2: Checks tools/check/And every one of them is a name.ts;test is a package of each area test/* Under * *test.ts,
// Only the source files are still compiled; the changes are left in the packages. Then the wires and tests are checked, and there's no need to change here.
import fs from 'node:fs';
import path from 'node:path';
import { listWorkspaces } from '../check/lib/workspace.js';

// verify Three inspections in step 1; check Five steps not included in step 3 (11) Section 1.3 3; trace On the sixth run alone)
export const STEP1_CHECKS: readonly string[] = ['toolchain', 'text', 'tsconfig'];
export const NOT_IN_CHECK: readonly string[] = ['trace', 'commit', 'release', 'rename', 'diffscope'];

// 11 Section 8.2 AcceptanceItem.needs- The value of the...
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

// Test file top level export const needs= [...] (11 section 1.3); reading and compilation products, not implementing them.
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

// Change the workspace package where it is; change the configuration of the root directory, when all packages are affected.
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
