import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { diff, snapshot } from '../src/accept/fs.js';

function tmp(label: string): string {
  // This document is available at www.un.org/sc/un.htm.packages/testkit/dist/test/Four floors up are the base of the warehouse; the temporary catalogue is only on board out/tmp/Down (%1)CR-15).
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'out', 'tmp', `testkit-fs-${process.pid}-${label}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

test('fs.snapshot 与 fs.diff：新增、删除、内容改了都能报，没动的不报，忽略的路径不算', async () => {
  const dir = tmp('diff');
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one');
  fs.writeFileSync(path.join(dir, 'sub', 'b.txt'), 'two');
  fs.writeFileSync(path.join(dir, 'keep.txt'), 'same');
  fs.mkdirSync(path.join(dir, 'skip'));
  fs.writeFileSync(path.join(dir, 'skip', 'x.log'), 'noise');
  const before = await snapshot(dir, { ignore: ['skip'] });
  fs.writeFileSync(path.join(dir, 'a.txt'), 'ONE');
  fs.rmSync(path.join(dir, 'sub', 'b.txt'));
  fs.writeFileSync(path.join(dir, 'new.txt'), 'fresh');
  fs.writeFileSync(path.join(dir, 'skip', 'y.log'), 'more noise');
  const after = await snapshot(dir, { ignore: ['skip'] });
  const result = diff(before, after);
  assert.deepEqual(result.added, ['new.txt']);
  assert.deepEqual(result.removed, ['sub/b.txt']);
  assert.deepEqual(result.changed, ['a.txt']);
  assert.equal(result.empty, false);
  assert.equal(diff(after, after).empty, true);
});

test('fs.snapshot：目录本身也记；符号链接按链接记，不跟进去；根目录不存在算空快照', async () => {
  const dir = tmp('links');
  fs.mkdirSync(path.join(dir, 'd'));
  fs.symlinkSync('d', path.join(dir, 'link'));
  const snap = await snapshot(dir);
  assert.equal(snap.get('d')?.kind, 'dir');
  assert.equal(snap.get('link')?.kind, 'symlink');
  assert.equal((await snapshot(path.join(dir, 'missing'))).size, 0);
});
