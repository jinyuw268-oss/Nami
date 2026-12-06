// macOS 小磁盘故障驱动（11 第 7.1 节 FaultDriver，V-11-10）：用系统自带的 hdiutil 建一块很小的 HFS+ 映像挂上，
// 数据目录放进挂载点，再用 filler 文件写满，看本机服务“写入失败即停”（01 第 6.5 节）。release 截短 filler 腾出空间，
// 对应“清理空间后重新启动”。只给测试和手测用，不进安装包；只许在仓库的 out/tmp/ 下（CR-15）。
// hdiutil 的参数对照 macOS 26.2 的 man hdiutil 核过：create -size/-fs/-volname/-layout，attach -nobrowse -mountpoint，detach [-force]。
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../check/lib/files.js';

export type Runner = (file: string, args: readonly string[]) => { status: number | null; stderr: string };
export type AppendChunk = (file: string, chunk: Uint8Array) => void;

export interface SmallDisk { image: string; mountpoint: string }

const CHUNK = 65536;
const FILLER = 'filler';

function hdiutil(run: Runner, args: readonly string[]): void {
  const result = run('hdiutil', args);
  if (result.status !== 0) throw new Error(`hdiutil ${args[0] ?? ''} 失败（退出码 ${String(result.status)}）：${result.stderr.trim()}`);
}

function insideOutTmp(dir: string): boolean {
  const relative = path.relative(path.join(repoRoot, 'out', 'tmp'), path.resolve(dir));
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** 在 dir 里建 smalldisk.dmg 并挂到 dir/mnt。 */
export function mount(opts: { dir: string; sizeMb: number }, run: Runner): SmallDisk {
  if (!insideOutTmp(opts.dir)) throw new Error(`小磁盘只许建在仓库的 out/tmp/ 下（CR-15），收到 ${opts.dir}`);
  if (!Number.isInteger(opts.sizeMb) || opts.sizeMb < 1 || opts.sizeMb > 1024) throw new Error(`sizeMb 要是 1 到 1024 的整数，收到 ${opts.sizeMb}`);
  const image = path.join(opts.dir, 'smalldisk.dmg');
  const mountpoint = path.join(opts.dir, 'mnt');
  fs.mkdirSync(mountpoint, { recursive: true });
  hdiutil(run, ['create', '-size', `${opts.sizeMb}m`, '-fs', 'HFS+', '-volname', 'smalldisk', '-layout', 'NONE', image]);
  hdiutil(run, ['attach', '-nobrowse', '-mountpoint', mountpoint, image]);
  return { image, mountpoint };
}

/** 往 mountpoint/filler 里按 64 KiB 一块写，直到 ENOSPC；返回写进去的字节数。 */
export function fill(mountpoint: string, append: AppendChunk): number {
  const file = path.join(mountpoint, FILLER);
  const chunk = new Uint8Array(CHUNK);
  let written = 0;
  for (;;) {
    try {
      append(file, chunk);
    } catch (error) {
      // 预期失败：磁盘写满正是要造的状态。只收 ENOSPC，别的写入错误照常抛出。
      if (error instanceof Error && 'code' in error && error.code === 'ENOSPC') return written;
      throw error;
    }
    written += chunk.length;
  }
}

/** 把 filler 截短 bytes 个字节，返回它剩下的大小。 */
export function release(mountpoint: string, bytes: number): number {
  const file = path.join(mountpoint, FILLER);
  const size = Math.max(0, fs.statSync(file).size - bytes);
  fs.truncateSync(file, size);
  return size;
}

/** 卸载；有文件还开着（本机服务没退干净）时再加 -force。 */
export function unmount(mountpoint: string, run: Runner): void {
  if (run('hdiutil', ['detach', mountpoint]).status === 0) return;
  hdiutil(run, ['detach', mountpoint, '-force']);
}
