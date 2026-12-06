import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootShell, type AppLike } from '../src/app-start.js';

test('先设三个路径，再建外壳，等 ready 之后才启动', async () => {
  const calls: string[] = [];
  const app: AppLike = {
    setPath: (name) => calls.push(`setPath ${name}`),
    setAppLogsPath: () => calls.push('setAppLogsPath'),
    whenReady: () => {
      calls.push('whenReady');
      return Promise.resolve();
    },
  };
  await bootShell({
    app, dataDir: '/data', makeDir: () => undefined,
    build: () => {
      calls.push('build');
      return { start: () => calls.push('start') };
    },
  });
  assert.deepEqual(calls, ['setPath userData', 'setPath crashDumps', 'setAppLogsPath', 'build', 'whenReady', 'start']);
});

test('数据目录不合格：不等 ready、不建外壳、不启动', async () => {
  const calls: string[] = [];
  const app: AppLike = { setPath: () => undefined, setAppLogsPath: () => undefined, whenReady: () => { calls.push('whenReady'); return Promise.resolve(); } };
  await assert.rejects(bootShell({ app, dataDir: 'rel', makeDir: () => undefined, build: () => { calls.push('build'); return { start: () => calls.push('start') }; } }), /绝对路径/);
  assert.deepEqual(calls, []);
});
