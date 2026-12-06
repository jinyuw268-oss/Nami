import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { gitInProgress, readStaged, stagedSha256 } from '../../../check/lib/staged.js';
import { git, makeRepo, stage } from '../../git-support.js';

function sha256(content: string | Uint8Array): string {
  return createHash('sha256').update(content).digest('hex');
}

function summary(root: string): string[] {
  return readStaged(root).map((c) => `${c.status} ${c.path} +${c.added} -${c.removed}${c.binary ? ' binary' : ''}`);
}

test('[CR-20] 暂存区的改动：新增、修改、删除，各自的增删行数；改名按删除加新增算；路径含空格与中文也认', () => {
  const root = makeRepo('staged', { 'a.txt': '1\n2\n3\n', 'b.txt': 'x\n', 'old name.txt': 'same\n' });
  stage(root, { 'a.txt': '1\nTWO\n3\n4\n', 'b.txt': null, '新文件 一.ts': 'export {};\n' });
  git(root, ['mv', 'old name.txt', 'new name.txt']);
  assert.deepEqual(summary(root).sort(), ['A new name.txt +1 -0', 'A 新文件 一.ts +1 -0', 'D b.txt +0 -1', 'D old name.txt +0 -1', 'M a.txt +2 -1']);
});

test('[CR-20] 二进制文件的增删行数记 0，并标出来；模式与新内容的标识也读出来', () => {
  const root = makeRepo('staged-binary');
  stage(root, { 'blob.bin': Uint8Array.from([0, 1, 2, 3]), 'run.sh': '#!/bin/sh\n' });
  const changes = readStaged(root);
  const blob = changes.find((c) => c.path === 'blob.bin');
  assert.deepEqual([blob?.status, blob?.binary, blob?.added, blob?.removed, blob?.mode], ['A', true, 0, 0, '100644']);
  assert.equal(changes.find((c) => c.path === 'run.sh')?.mode, '100644');
});

test('[CR-21] 暂存文件新内容的 SHA-256 取暂存区里的那一份，不是工作树里的', () => {
  const root = makeRepo('staged-sha');
  stage(root, { 'a.txt': 'staged\n' });
  fs.writeFileSync(path.join(root, 'a.txt'), 'edited after staging\n');
  const change = readStaged(root).find((c) => c.path === 'a.txt');
  assert.notEqual(change, undefined);
  if (change !== undefined) assert.equal(stagedSha256(root, change), sha256('staged\n'));
});

test('[CR-20] 还没有第一个提交时，暂存的都算新增', () => {
  const root = makeRepo('staged-unborn');
  const fresh = path.join(root, 'sub');
  fs.mkdirSync(fresh);
  git(fresh, ['init', '-q', '-b', 'main']);
  stage(fresh, { 'a.txt': 'x\n' });
  assert.deepEqual(summary(fresh), ['A a.txt +1 -0']);
});

test('[CR-21] git commit -- <路径> 时钩子里的暂存区是临时索引：GIT_INDEX_FILE 指到哪就读哪', () => {
  const root = makeRepo('staged-index', { 'a.txt': '1\n' });
  stage(root, { 'staged-for-real.txt': 'x\n' });
  const temp = path.join(root, '.git', 'temp-index');
  fs.copyFileSync(path.join(root, '.git', 'index'), temp);
  git(root, ['reset', '-q']);
  const before = process.env['GIT_INDEX_FILE'];
  process.env['GIT_INDEX_FILE'] = temp;
  try {
    assert.deepEqual(summary(root), ['A staged-for-real.txt +1 -0']);
  } finally {
    if (before === undefined) delete process.env['GIT_INDEX_FILE'];
    else process.env['GIT_INDEX_FILE'] = before;
  }
  assert.deepEqual(summary(root), []);
});

test('[CR-21] git 自己在生成提交（合并、回退、拣选）时认得出来，一般工作树和链接工作树都一样', () => {
  const root = makeRepo('progress');
  assert.equal(gitInProgress(root), undefined);
  fs.writeFileSync(path.join(root, '.git', 'MERGE_HEAD'), `${git(root, ['rev-parse', 'HEAD']).trim()}\n`);
  assert.equal(gitInProgress(root), 'merge');
  fs.rmSync(path.join(root, '.git', 'MERGE_HEAD'));
  const linked = path.join(root, 'linked');
  git(root, ['worktree', 'add', '-q', '-b', 'side', linked]);
  assert.equal(gitInProgress(linked), undefined);
  const marker = path.resolve(linked, git(linked, ['rev-parse', '--git-path', 'REVERT_HEAD']).trim());
  fs.writeFileSync(marker, `${git(root, ['rev-parse', 'HEAD']).trim()}\n`);
  assert.equal(gitInProgress(linked), 'revert');
  assert.equal(gitInProgress(root), undefined);
});
