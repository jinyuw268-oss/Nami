import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { installHooks } from '../../hooks/install.js';
import { makeRepo } from '../git-support.js';
import { assertOwnHooksDir, copyHooks, hooksDirOf } from './hook-support.js';

// Put one in the one-time warehouse.tools/hooks/Put it in itself.git/hooks/;confirming first hooks The catalogue is in this warehouse before it's loaded into the real warehouse outside.
function repoWithHooks(label: string): string {
  const root = makeRepo(label);
  copyHooks(root);
  assertOwnHooksDir(root);
  return root;
}

test('[CR-21] hooks:install 把 pre-commit、commit-msg 复制进 git 的钩子目录并加执行权限', () => {
  const root = repoWithHooks('install-fresh');
  const result = installHooks(root, 'pipe');
  assert.equal(result.status, 0, result.output);
  for (const name of ['pre-commit', 'commit-msg']) {
    const installed = path.join(hooksDirOf(root), name);
    assert.equal(fs.readFileSync(installed, 'utf8'), fs.readFileSync(path.join(root, 'tools', 'hooks', name), 'utf8'), name);
    assert.ok((fs.statSync(installed).mode & 0o111) !== 0, `${name} 要有执行权限`);
  }
});

test('[CR-21] 已装着带“team-agent 提交钩子”标记的旧版：覆盖成新版', () => {
  const root = repoWithHooks('install-upgrade');
  const old = path.join(hooksDirOf(root), 'pre-commit');
  fs.writeFileSync(old, '#!/bin/sh\n# team-agent 提交钩子 旧版\nexit 0\n', { mode: 0o755 });
  assert.equal(installHooks(root, 'pipe').status, 0);
  assert.equal(fs.readFileSync(old, 'utf8'), fs.readFileSync(path.join(root, 'tools', 'hooks', 'pre-commit'), 'utf8'));
});

test('[CR-21] 钩子目录里有别人的同名钩子：不覆盖，退出码不是 0，说明里点明', () => {
  const root = repoWithHooks('install-foreign');
  const foreign = path.join(hooksDirOf(root), 'pre-commit');
  fs.writeFileSync(foreign, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const result = installHooks(root, 'pipe');
  assert.notEqual(result.status, 0);
  assert.match(result.output, /是别的钩子，没有覆盖/);
  assert.equal(fs.readFileSync(foreign, 'utf8'), '#!/bin/sh\nexit 0\n');
});
