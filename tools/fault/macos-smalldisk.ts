// macOS Small disk failure driver (11 Section 7.1 FaultDriver, V-11-10: Bringed with the system hdiutil It's a small piece.HFS+Image on the map.
// Data directory in mount point, reuse filler The file is full, read the "Fault or Break" service.release Short filler Free up the room.
// Relaunching of the "cleaning space" only for testing and hand-checking, not for installation; only for storage out/tmp/Down (%1)CR-15).
// hdiutil Parameters to compare macOS 26.2 The man hdiutil ENDED: create -size/-fs/-volname/-layout, attach -nobrowse -mountpoint, detach [-force].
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

/** Yes.dir Li-jae.smalldisk.dmg and hang on to dir/mnt. */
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

/** Go on.mountpoint/filler In the press 64 KiB One piece, until ENOSPC;returning to the bytes written in.*/
export function fill(mountpoint: string, append: AppendChunk): number {
  const file = path.join(mountpoint, FILLER);
  const chunk = new Uint8Array(CHUNK);
  let written = 0;
  for (;;) {
    try {
      append(file, chunk);
    } catch (error) {
      // Expected failure: disks are written in exactly the state to be built. Only collected ENOSPC Other writing errors are thrown out as usual.
      if (error instanceof Error && 'code' in error && error.code === 'ENOSPC') return written;
      throw error;
    }
    written += chunk.length;
  }
}

/** - Put it on.filler Short bytes A byte, return the rest of it.*/
export function release(mountpoint: string, bytes: number): number {
  const file = path.join(mountpoint, FILLER);
  const size = Math.max(0, fs.statSync(file).size - bytes);
  fs.truncateSync(file, size);
  return size;
}

/** Unmount; when there are files on (this machine service is not clean) add -force. */
export function unmount(mountpoint: string, run: Runner): void {
  if (run('hdiutil', ['detach', mountpoint]).status === 0) return;
  hdiutil(run, ['detach', mountpoint, '-force']);
}
