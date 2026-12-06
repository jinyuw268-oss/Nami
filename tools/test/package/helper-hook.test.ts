import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { helperHook } from '../../helper/build.js';
import { makeTempDir, writeFiles } from '../support.js';

test('[P1-24] 辅助程序的钩子：packager 拷完额外资源后，把它放进正在拼的 .app 的 layout.helper，权限 0755，没有留下临时文件', async () => {
  const root = makeTempDir('helper-hook');
  writeFiles(root, { 'built/product-helper': 'helper-bytes' });
  const hook = helperHook(path.join(root, 'built', 'product-helper'), 'Product.app', 'Contents/Helpers/product-helper');
  const buildPath = path.join(root, 'build');
  await hook({ buildPath });
  const target = path.join(buildPath, 'Product.app', 'Contents', 'Helpers', 'product-helper');
  assert.equal(fs.readFileSync(target, 'utf8'), 'helper-bytes');
  assert.equal(fs.statSync(target).mode & 0o777, 0o755);
  assert.deepEqual(fs.readdirSync(path.dirname(target)), ['product-helper']);
});

test('[P1-24] 辅助程序的钩子：源文件不在就抛错（不静默放一个空的）', async () => {
  const root = makeTempDir('helper-hook-missing');
  const hook = helperHook(path.join(root, '没有'), 'Product.app', 'Contents/Helpers/product-helper');
  await assert.rejects(async () => hook({ buildPath: path.join(root, 'build') }), /ENOENT/);
});
