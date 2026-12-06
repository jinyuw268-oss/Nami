// 2-22：真 product-helper 把 WebP、GIF、长边 6000 的 PNG 转进 127.0.0.1 夹具请求；没有辅助程序时三张换成一行文字。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runImageCase } from '../../scenarios/2-images.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('[2-22] 真辅助程序：夹具请求里是转换、缩小后的图，原图不动', async () => {
  const run = await runImageCase(ROOT, 'converted');
  assert.deepEqual(run.problems, [], run.notes.join('；'));
});

test('[2-22] 没有辅助程序：三张都换成一行文字，调用照常发出', async () => {
  const run = await runImageCase(ROOT, 'replaced');
  assert.deepEqual(run.problems, [], run.notes.join('；'));
});
