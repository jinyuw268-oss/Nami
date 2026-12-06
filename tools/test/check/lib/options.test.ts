import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { parseCheckArgs } from '../../../check/lib/options.js';

const root = path.resolve('fixture-root');

test('不带参数：查仓库根下的全部文件', () => {
  assert.deepEqual(parseCheckArgs([], root), { root, selection: { kind: 'all' } });
});

test('--root 与 --json', () => {
  assert.deepEqual(parseCheckArgs(['--root', 'other', '--json', 'r.json'], root), { root: path.resolve('other'), selection: { kind: 'all' }, json: 'r.json' });
});

test('--files 收下到下一个开关为止的全部路径', () => {
  assert.deepEqual(parseCheckArgs(['--files', 'a.ts', 'b/c.ts', '--json', 'r.json'], root), { root, selection: { kind: 'files', files: ['a.ts', 'b/c.ts'] }, json: 'r.json' });
});

test('--staged、--changed', () => {
  assert.deepEqual(parseCheckArgs(['--staged'], root).selection, { kind: 'staged' });
  assert.deepEqual(parseCheckArgs(['--changed'], root).selection, { kind: 'changed' });
});

test('参数不对时抛错：--files 后没有路径、两种选法同时给、不认识的参数、缺值', () => {
  assert.throws(() => parseCheckArgs(['--files'], root), /--files 后面要有路径/);
  assert.throws(() => parseCheckArgs(['--staged', '--changed'], root), /只能选一种/);
  assert.throws(() => parseCheckArgs(['--verbose'], root), /不认识的参数：--verbose/);
  assert.throws(() => parseCheckArgs(['--json'], root), /--json 后面要有路径/);
});
