import { test } from 'node:test';
import assert from 'node:assert/strict';
import { configurePaths, shellPaths, type PathApp } from '../src/paths.js';

test('三个落盘位置都进数据目录；先建目录再设置；日志目录是 <数据目录>/logs', () => {
  const calls: string[] = [];
  const app: PathApp = {
    setPath: (name, value) => calls.push(`setPath ${name} ${value}`),
    setAppLogsPath: (value) => calls.push(`setAppLogsPath ${value}`),
  };
  const paths = configurePaths(app, '/data/dir', (dir) => calls.push(`mkdir ${dir}`));
  assert.deepEqual(paths, { userData: '/data/dir/shell/userData', crashDumps: '/data/dir/shell/crashDumps', logs: '/data/dir/logs' });
  assert.deepEqual(calls, [
    'mkdir /data/dir/shell/userData', 'mkdir /data/dir/shell/crashDumps', 'mkdir /data/dir/logs',
    'setPath userData /data/dir/shell/userData', 'setPath crashDumps /data/dir/shell/crashDumps', 'setAppLogsPath /data/dir/logs',
  ]);
  assert.deepEqual(shellPaths('/data/dir'), paths);
});

test('相对路径的数据目录拒绝，什么也不设', () => {
  const calls: string[] = [];
  const app: PathApp = { setPath: () => calls.push('x'), setAppLogsPath: () => calls.push('x') };
  assert.throws(() => configurePaths(app, 'relative/dir', () => calls.push('mk')), /绝对路径/);
  assert.deepEqual(calls, []);
});
