// 2-22: True product-helper- Put it on.WebP, GIF Long edge, 6000.PNG 127.0.0.1 Request for a handheld; three pieces in one line when no supporting procedures are available.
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
