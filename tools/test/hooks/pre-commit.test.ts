import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git, stage } from '../git-support.js';
import { commitCount, dirOf, GOOD_MESSAGE, hookRepo, npmCalls, tryCommit } from './hook-support.js';

const CHECK_FAST = 'run --silent check:fast -- --staged';
const CHECK_COMMIT = 'run --silent check:commit';

test('[CR-21] pre-commit 先跑 check:fast --staged、再跑 check:commit，都过就放行', () => {
  const repo = hookRepo('hook-pre-ok');
  stage(repo.root, { 'a.txt': 'x\n' });
  const result = tryCommit(repo, GOOD_MESSAGE, ['a.txt']);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(npmCalls(repo).slice(0, 2).map((call) => call.args), [CHECK_FAST, CHECK_COMMIT]);
  assert.equal(commitCount(repo.root), 2);
});

test('[CR-21] check:fast 不过就拦：没有新提交，check:commit 不再跑，说明里写“不用 --no-verify，不用 --amend”', () => {
  const repo = hookRepo('hook-pre-fast');
  stage(repo.root, { 'a.txt': 'x\n' });
  const result = tryCommit(repo, GOOD_MESSAGE, ['a.txt'], { FAKE_NPM_FAST: '1' });
  assert.notEqual(result.status, 0);
  assert.deepEqual(npmCalls(repo).map((call) => call.args), [CHECK_FAST]);
  assert.equal(commitCount(repo.root), 1);
  assert.match(result.stderr, /--no-verify/);
  assert.match(result.stderr, /--amend/);
});

test('[CR-21] check:commit 不过也拦', () => {
  const repo = hookRepo('hook-pre-commitcheck');
  stage(repo.root, { 'a.txt': 'x\n' });
  const result = tryCommit(repo, GOOD_MESSAGE, ['a.txt'], { FAKE_NPM_COMMIT: '1' });
  assert.notEqual(result.status, 0);
  assert.deepEqual(npmCalls(repo).slice(0, 2).map((call) => call.args), [CHECK_FAST, CHECK_COMMIT]);
  assert.equal(commitCount(repo.root), 1);
});

test('[CR-21] 这个工作树还没装依赖：拦下并说明先 npm ci，不静默放行，也没去调 npm', () => {
  const repo = hookRepo('hook-pre-nodeps', { dependencies: false });
  stage(repo.root, { 'a.txt': 'x\n' });
  const result = tryCommit(repo, GOOD_MESSAGE, ['a.txt']);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /npm ci/);
  assert.deepEqual(npmCalls(repo), []);
  assert.equal(commitCount(repo.root), 1);
});

test('[CR-21] PATH 里没有 npm：拦下并说明按 AGENTS.md 放好工具链', () => {
  const repo = hookRepo('hook-pre-nonpm');
  stage(repo.root, { 'a.txt': 'x\n' });
  const result = tryCommit(repo, GOOD_MESSAGE, ['a.txt'], { PATH: dirOf('git') });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /找不到 npm/);
  assert.equal(commitCount(repo.root), 1);
});

test('[CR-21] 链接工作树里提交：钩子在那个工作树里跑，git commit -- <路径> 的临时索引传给了 npm', () => {
  const repo = hookRepo('hook-pre-linked');
  const linked = path.join(repo.root, 'linked');
  git(repo.root, ['worktree', 'add', '-q', '-b', 'side', linked]);
  fs.mkdirSync(path.join(linked, 'node_modules', 'typescript'), { recursive: true });
  stage(linked, { 'b.txt': 'y\n' });
  const result = tryCommit(repo, GOOD_MESSAGE, ['b.txt'], {}, linked);
  assert.equal(result.status, 0, result.stderr);
  const [first] = npmCalls(repo);
  assert.notEqual(first, undefined, '钩子没有调用 npm');
  if (first !== undefined) {
    assert.equal(fs.realpathSync(first.cwd), fs.realpathSync(linked));
    assert.notEqual(first.index, 'unset');
  }
  assert.equal(git(linked, ['rev-list', '--count', 'HEAD']).trim(), '2');
});
