import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fill, mount, release, unmount, type Runner } from '../../fault/macos-smalldisk.js';
import { makeTempDir } from '../support.js';

function recorder(status = 0): { run: Runner; calls: string[][] } {
  const calls: string[][] = [];
  const run: Runner = (file, args) => {
    calls.push([file, ...args]);
    return { status, stderr: status === 0 ? '' : 'hdiutil: attach failed' };
  };
  return { run, calls };
}

test('[V-11-10] mount：在给的目录里建 HFS+ 小映像，挂在 mnt 上且不在访达里出现', () => {
  const dir = makeTempDir('mount');
  const { run, calls } = recorder();
  const disk = mount({ dir, sizeMb: 4 }, run);
  assert.deepEqual(disk, { image: path.join(dir, 'smalldisk.dmg'), mountpoint: path.join(dir, 'mnt') });
  assert.deepEqual(calls, [
    ['hdiutil', 'create', '-size', '4m', '-fs', 'HFS+', '-volname', 'smalldisk', '-layout', 'NONE', disk.image],
    ['hdiutil', 'attach', '-nobrowse', '-mountpoint', disk.mountpoint, disk.image],
  ]);
  assert.ok(fs.statSync(disk.mountpoint).isDirectory());
});

test('[CR-15] mount：目录不在仓库的 out/tmp/ 下就拒绝，不调 hdiutil', () => {
  const { run, calls } = recorder();
  assert.throws(() => mount({ dir: path.resolve('..'), sizeMb: 4 }, run), /out\/tmp\//);
  assert.deepEqual(calls, []);
});

test('[V-11-10] mount：大小不是 1 到 1024 的整数兆就拒绝', () => {
  const dir = makeTempDir('size');
  const { run } = recorder();
  assert.throws(() => mount({ dir, sizeMb: 0 }, run), /sizeMb/);
  assert.throws(() => mount({ dir, sizeMb: 1.5 }, run), /sizeMb/);
});

test('[V-11-10] mount：hdiutil 失败时报出它的 stderr', () => {
  const dir = makeTempDir('fail');
  const { run } = recorder(1);
  assert.throws(() => mount({ dir, sizeMb: 4 }, run), /hdiutil: attach failed/);
});

test('[V-11-10] fill：往 filler 里一直写到 ENOSPC，返回写进去的字节数', () => {
  const mountpoint = makeTempDir('fill');
  let budget = 3 * 65536 + 100;
  const writes: string[] = [];
  const bytes = fill(mountpoint, (file, chunk) => {
    writes.push(file);
    if (budget < chunk.length) throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });
    budget -= chunk.length;
  });
  assert.equal(bytes, 3 * 65536);
  assert.deepEqual([...new Set(writes)], [path.join(mountpoint, 'filler')]);
});

test('[V-11-10] fill：ENOSPC 以外的写入错误照常抛出', () => {
  const mountpoint = makeTempDir('fill-eio');
  assert.throws(
    () => fill(mountpoint, () => { throw Object.assign(new Error('i/o error'), { code: 'EIO' }); }),
    /i\/o error/,
  );
});

test('[V-11-10] release：把 filler 截短，腾出给定的字节数', () => {
  const mountpoint = makeTempDir('release');
  fs.writeFileSync(path.join(mountpoint, 'filler'), Buffer.alloc(1000));
  assert.equal(release(mountpoint, 300), 700);
  assert.equal(fs.statSync(path.join(mountpoint, 'filler')).size, 700);
  assert.equal(release(mountpoint, 5000), 0);
});

test('[V-11-10] unmount：先正常卸载，失败再加 -force', () => {
  const mountpoint = makeTempDir('unmount');
  const calls: string[][] = [];
  const run: Runner = (file, args) => {
    calls.push([file, ...args]);
    return { status: args.includes('-force') ? 0 : 16, stderr: 'resource busy' };
  };
  unmount(mountpoint, run);
  assert.deepEqual(calls, [['hdiutil', 'detach', mountpoint], ['hdiutil', 'detach', mountpoint, '-force']]);
});
