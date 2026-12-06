import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SandboxPolicy } from '@product/contracts';
import { inferDenials, type InferInput } from '../src/sandbox/infer.js';

const POLICY: SandboxPolicy = {
  v: 1, read: { mode: 'all_except', deny: [] },
  write: [{ path: '/w/ws', subtree: true }, { path: '/w/scratch', subtree: true }],
  writeDeny: [{ path: '/w/ws/.git', subtree: true }],
  net: { mode: 'none' }, exec: { mode: 'any' },
};

function input(change: Partial<InferInput>): InferInput {
  return { exitCode: 1, stderr: '', patterns: ['operation not permitted', 'permission denied'], cwd: '/w/ws', home: '/w/home', policy: POLICY, at: 5, ...change };
}

test('[06-4.4 第 3 档] 非零退出、错误输出里有提示、能找出边界外的路径：记一条推断的写入拦截', () => {
  const found = inferDenials(input({ stderr: 'touch: /w/elsewhere/a.txt: Operation not permitted\n' }));
  assert.deepEqual(found, [{ op: 'write', target: '/w/elsewhere/a.txt', via: 'inferred', at: 5 }]);
});

test('[06-4.4 第 3 档] 提示文字不分大小写；相对路径按当前目录、~ 按用户主目录换成绝对路径', () => {
  assert.deepEqual(inferDenials(input({ stderr: 'cp: ../out/b: PERMISSION DENIED' })).map((d) => d.target), ['/w/out/b']);
  assert.deepEqual(inferDenials(input({ stderr: 'cannot create ~/x.txt: permission denied' })).map((d) => d.target), ['/w/home/x.txt']);
});

test('[06-4.4 第 3 档] 找不出路径，或路径都在可写范围里：目标记为 unknown；可写范围里被 writeDeny 盖住的算边界外', () => {
  assert.deepEqual(inferDenials(input({ stderr: 'operation not permitted' })).map((d) => d.target), ['unknown']);
  assert.deepEqual(inferDenials(input({ stderr: 'open /w/ws/src/a.ts: permission denied' })).map((d) => d.target), ['unknown']);
  assert.deepEqual(inferDenials(input({ stderr: 'open /w/ws/.git/config: permission denied' })).map((d) => d.target), ['/w/ws/.git/config']);
});

test('[06-4.4 第 3 档] 不推断：退出码是 0 或被信号结束、没有提示、没有配提示文字', () => {
  const text = 'rm: /w/x: Operation not permitted';
  assert.deepEqual(inferDenials(input({ exitCode: 0, stderr: text })), []);
  assert.deepEqual(inferDenials(input({ exitCode: null, stderr: text })), []);
  assert.deepEqual(inferDenials(input({ stderr: 'rm: /w/x: no such file' })), []);
  assert.deepEqual(inferDenials(input({ stderr: text, patterns: [] })), []);
});

test('[06-4.4 第 3 档] 同一个路径只记一次，最多记 5 条', () => {
  const same = inferDenials(input({ stderr: 'a: /w/o/1: Operation not permitted\nb: /w/o/1: Operation not permitted' }));
  assert.equal(same.length, 1);
  const many = inferDenials(input({ stderr: [1, 2, 3, 4, 5, 6, 7].map((n) => `x: /w/o/${n}: Operation not permitted`).join('\n') }));
  assert.equal(many.length, 5);
});

test('[06-4.4 第 3 档] 报错的程序自己的路径（shell 名作前缀）不当作被拦的目标', () => {
  const stderr = '/w/shell: 1: cannot create /w/elsewhere/a.txt: Operation not permitted';
  assert.deepEqual(inferDenials(input({ stderr, ignore: ['/w/shell'] })).map((d) => d.target), ['/w/elsewhere/a.txt']);
  assert.deepEqual(inferDenials(input({ stderr })).map((d) => d.target), ['/w/shell', '/w/elsewhere/a.txt']);
});

test('[06-4.4][Z-410] kill 被拦：认 “kill: … Operation not permitted” 一类的写法（shell 内建和 kill 命令），记成发信号（exec，对象是 kill），不当成路径', () => {
  for (const stderr of [
    'kill: kill 4242 failed: operation not permitted', '/bin/sh: kill: (4242) - Operation not permitted', 'kill: 4242: Operation not permitted',
    '/bin/kill: 4242: Operation not permitted',
  ]) {
    assert.deepEqual(inferDenials(input({ stderr })), [{ op: 'exec', target: 'kill', via: 'inferred', at: 5 }], stderr);
  }
});

test('[06-4.4][Z-410] kill 被拦：同一次输出里还有别的越界写时两条都记，kill 的不重复；认不出的写法（别的程序自己调接口发信号失败）照第 3 档的通常做法', () => {
  const both = inferDenials(input({ stderr: 'kill: 4242: Operation not permitted\nkill: 4243: Operation not permitted\ntouch: /w/elsewhere/a: Operation not permitted' }));
  assert.deepEqual(both.map((denial) => [denial.op, denial.target]), [['exec', 'kill'], ['write', '/w/elsewhere/a']]);
  assert.deepEqual(inferDenials(input({ stderr: 'node: could not stop 4242: operation not permitted' })).map((denial) => denial.op), ['write']);
});
