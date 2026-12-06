// 真辅助程序（helper/macos 的 product-helper）：要对它起真的沙箱子进程的测试共用这一份（06b 第 8 节；P1-20）。
// 构建与缓存方式同 tools/conformance/helper.ts 的 ensureHelper：按 helper/macos 全部源文件的摘要缓存在 out/helper/<摘要>/，
// 源文件没改就不再编译，两边共用同一份产物。packages 不能依赖 tools，所以这里是同一做法的一份副本，缓存目录和摘要算法保持一致。
// 只做不弹系统授权框的事：不碰文稿、桌面、下载，不控制别的应用，不用钥匙串（那些归现场实验）。
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PRODUCT = 'product-helper';
const PACKAGE_MARKER = path.join('helper', 'macos', 'Package.swift');

/** 从本文件往上找仓库根（有 helper/macos/Package.swift 的那一层），不依赖编译产物放在第几层。 */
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

/** 返回 product-helper 的路径；同一摘要已有产物就直接用，没有就编译。`root` 不给就从本文件往上找。 */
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
