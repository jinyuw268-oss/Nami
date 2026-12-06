import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withPrivateTmp } from '../../package/tmp.js';
import { makeTempDir } from '../support.js';

function withTmpdir<T>(value: string | undefined, body: () => Promise<T>): Promise<T> {
  const before = process.env['TMPDIR'];
  if (value === undefined) delete process.env['TMPDIR'];
  else process.env['TMPDIR'] = value;
  return body().finally(() => {
    if (before === undefined) delete process.env['TMPDIR'];
    else process.env['TMPDIR'] = before;
  });
}

test('私有目录建在 <根>/out/tmp/ 下，期间 TMPDIR 指向它，结束后目录删掉、TMPDIR 还原', async () => {
  const root = makeTempDir('priv');
  await withTmpdir('/original', async () => {
    let seen = '';
    const result = await withPrivateTmp(root, 'pack', async (dir) => {
      seen = dir;
      assert.equal(process.env['TMPDIR'], dir);
      assert.ok(dir.startsWith(`${path.join(root, 'out', 'tmp')}${path.sep}pack-`), dir);
      assert.ok(fs.statSync(dir).isDirectory());
      fs.writeFileSync(path.join(dir, 'x'), 'x');
      return 7;
    });
    assert.equal(result, 7);
    assert.equal(fs.existsSync(seen), false);
    assert.equal(process.env['TMPDIR'], '/original');
  });
});

test('原来没有 TMPDIR：结束后也不留这个变量', async () => {
  const root = makeTempDir('priv-unset');
  await withTmpdir(undefined, async () => {
    await withPrivateTmp(root, 'pack', async () => 0);
    assert.equal('TMPDIR' in process.env, false);
  });
});

test('body 抛错也清理目录并还原 TMPDIR，错误原样抛出', async () => {
  const root = makeTempDir('priv-throw');
  await withTmpdir('/original', async () => {
    let seen = '';
    await assert.rejects(
      withPrivateTmp(root, 'pack', async (dir) => {
        seen = dir;
        throw new Error('boom');
      }),
      /boom/,
    );
    assert.equal(fs.existsSync(seen), false);
    assert.equal(process.env['TMPDIR'], '/original');
  });
});

test('同一标签连续两次拿到不同的目录', async () => {
  const root = makeTempDir('priv-two');
  const seen: string[] = [];
  for (let i = 0; i < 2; i++) await withPrivateTmp(root, 'pack', async (dir) => void seen.push(dir));
  assert.equal(new Set(seen).size, 2);
});
