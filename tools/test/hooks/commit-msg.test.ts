import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { stage } from '../git-support.js';
import { commitCount, dirOf, GOOD_MESSAGE, hookRepo, hooksDirOf, npmCalls, tryCommit } from './hook-support.js';

// Run hook script directly (without)git commit) indicates that the file is given by the caller... by pressing its first line #!/bin/sh Run, PATH I can find it when I'm being narrowed down.sh.
function runHook(root: string, env: NodeJS.ProcessEnv, file: string): { status: number | null; stderr: string } {
  const result = spawnSync(path.join(hooksDirOf(root), 'commit-msg'), [file], { cwd: root, env, encoding: 'utf8' });
  return { status: result.status, stderr: result.stderr };
}

test('[CR-21] commit-msg 把说明文件的绝对路径交给 check:commit --message，过了就放行', () => {
  const repo = hookRepo('hook-msg-ok');
  stage(repo.root, { 'a.txt': 'x\n' });
  const result = tryCommit(repo, GOOD_MESSAGE, ['a.txt']);
  assert.equal(result.status, 0, result.stderr);
  const message = npmCalls(repo).map((call) => call.args).find((args) => args.includes('--message'));
  assert.match(message ?? '', /^run --silent check:commit -- --message \/.*COMMIT_EDITMSG$/);
  assert.equal(commitCount(repo.root), 2);
});

test('[CR-21] check:commit --message 不过就拦：没有新提交，把 11 第 10.3 节的模板原样打出来，说明还在文件里', () => {
  const repo = hookRepo('hook-msg-fail');
  stage(repo.root, { 'a.txt': 'x\n' });
  const result = tryCommit(repo, GOOD_MESSAGE, ['a.txt'], { FAKE_NPM_MESSAGE: '1' });
  assert.notEqual(result.status, 0);
  assert.equal(commitCount(repo.root), 1);
  for (const expected of ['<范围>: <一句话', '为什么：<背景和问题', '验证：<命令>', '测试改动：无 | <原因>', '大改动：无 | <理由>', 'COMMIT_EDITMSG', '--no-verify', '--amend']) {
    assert.ok(result.stderr.includes(expected), `说明里应该有：${expected}`);
  }
});

test('[CR-21] 说明文件给的是相对路径也行：先转成绝对路径再进工作树根', () => {
  const repo = hookRepo('hook-msg-relative');
  fs.writeFileSync(path.join(repo.root, 'msg.txt'), GOOD_MESSAGE);
  const result = runHook(repo.root, repo.env, 'msg.txt');
  assert.equal(result.status, 0, result.stderr);
  const message = npmCalls(repo).map((call) => call.args).find((args) => args.includes('--message'));
  assert.equal(message, `run --silent check:commit -- --message ${path.join(repo.root, 'msg.txt')}`);
});

test('[CR-21] commit-msg 同样先看 npm 与依赖：没有就拦下并说明，不去调 npm', () => {
  const noDeps = hookRepo('hook-msg-nodeps', { dependencies: false });
  fs.writeFileSync(path.join(noDeps.root, 'msg.txt'), GOOD_MESSAGE);
  const first = runHook(noDeps.root, noDeps.env, 'msg.txt');
  assert.notEqual(first.status, 0);
  assert.match(first.stderr, /npm ci/);
  assert.deepEqual(npmCalls(noDeps), []);
  const noNpm = hookRepo('hook-msg-nonpm');
  fs.writeFileSync(path.join(noNpm.root, 'msg.txt'), GOOD_MESSAGE);
  const second = runHook(noNpm.root, { ...noNpm.env, PATH: dirOf('git') }, 'msg.txt');
  assert.notEqual(second.status, 0);
  assert.match(second.stderr, /找不到 npm/);
});
