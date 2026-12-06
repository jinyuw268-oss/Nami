// True Assistor (KNP)helper/macos It's...product-helper: Share this with the test of its real sandbox process (06b Section 8 P1-20).
// Build with Cache tools/conformance/helper.ts It's...ensureHelper: Press helper/macos Summary of all source files slowly exists out/helper/< Summary > /,
// The source file is not edited, and the same product is shared.packages I can't rely on it.tools So here's a copy of the same thing. Cache catalogue and summary algorithms are consistent.
// Do only what does not play the system authorization: do not touch scripts, desktops, downloads, control no other applications, do not use key strings (the ones that are on site).
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PRODUCT = 'product-helper';
const PACKAGE_MARKER = path.join('helper', 'macos', 'Package.swift');

/** Go up from this document to the warehouse root (Yes helper/macos/Package.swift The floor, not the layer of the compilation.*/
function findRepoRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (;;) {
    if (fs.existsSync(path.join(dir, PACKAGE_MARKER))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('找不到仓库根（没有 helper/macos/Package.swift）');
    dir = parent;
  }
}

function walk(dir: string, rel: string, out: string[]): void {
  for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const child = rel === '' ? entry.name : `${rel}/${entry.name}`;
    if (entry.name === '.build' || entry.name === '.swiftpm') continue;
    if (entry.isDirectory()) walk(dir, child, out);
    else if (entry.isFile()) out.push(child);
  }
}

function sourceDigest(packageDir: string): string {
  const files: string[] = [];
  walk(packageDir, '', files);
  const hash = crypto.createHash('sha256');
  for (const file of files.sort()) {
    hash.update(`${file}\0`);
    hash.update(fs.readFileSync(path.join(packageDir, file)));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 16);
}

/** Back product-helper the path of the same summary; the same summary is directly used, not compiled.`root`Go up the document or not.*/
export function ensureRealHelper(root: string = findRepoRoot()): string {
  const packageDir = path.join(root, 'helper', 'macos');
  const outDir = path.join(root, 'out', 'helper');
  const binary = path.join(outDir, sourceDigest(packageDir), PRODUCT);
  if (fs.existsSync(binary)) return binary;
  const swiftArgs = ['build', '-c', 'release', '--package-path', packageDir, '--scratch-path', path.join(outDir, 'build'),
    '--cache-path', path.join(outDir, 'cache'), '--config-path', path.join(outDir, 'config'), '--security-path', path.join(outDir, 'security')];
  execFileSync('swift', swiftArgs, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  const shown = execFileSync('swift', [...swiftArgs, '--show-bin-path'], { cwd: root, encoding: 'utf8' });
  fs.mkdirSync(path.dirname(binary), { recursive: true });
  const staging = `${binary}.tmp-${process.pid}`;
  fs.copyFileSync(path.join(shown.trim(), PRODUCT), staging);
  fs.chmodSync(staging, 0o755);
  fs.renameSync(staging, binary);
  return binary;
}
