import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseDevtoolsEndpoint, waitForEndpoint } from '../../shell-check/attach.js';
import { judgeCamera } from '../../shell-check/camera.js';
import { judgeLsSmoke, type LsSmokeObservation } from '../../shell-check/ls-smoke.js';
import type { LogEvent } from '../../shell-check/shell-log.js';
import { makeTempDir } from '../support.js';

test('[Z-497] 调试口地址：只认标准错误里 127.0.0.1 上的 DevTools 那一行', () => {
  const line = 'DevTools listening on ws://127.0.0.1:53123/devtools/browser/0b7c-11';
  assert.equal(parseDevtoolsEndpoint(`[123:ERROR] 别的输出\n${line}\n`), 'ws://127.0.0.1:53123/devtools/browser/0b7c-11');
  assert.equal(parseDevtoolsEndpoint('DevTools listening on ws://10.0.0.5:9222/devtools/browser/x'), undefined);
  assert.equal(parseDevtoolsEndpoint('Debugger listening on ws://127.0.0.1:9229/abc'), undefined);
  assert.equal(parseDevtoolsEndpoint(''), undefined);
});

test('[Z-497] 等调试口地址：文件里出现了就返回；文件还没有或一直没有这一行就超时', async () => {
  const file = path.join(makeTempDir('stderr'), 'stderr.log');
  let sleeps = 0;
  const sleep = (): Promise<void> => {
    sleeps += 1;
    if (sleeps === 3) fs.writeFileSync(file, 'DevTools listening on ws://127.0.0.1:1/devtools/browser/a\n');
    return Promise.resolve();
  };
  assert.equal(await waitForEndpoint(file, 10_000, sleep), 'ws://127.0.0.1:1/devtools/browser/a');
  assert.equal(await waitForEndpoint(path.join(makeTempDir('none'), 'stderr.log'), 1000, () => Promise.resolve()), undefined);
});

test('[Z-472] 摄像头：外壳立刻拒绝才算过；8 秒没结果、拿到了、权限查询说已允许，各算一条不过', () => {
  assert.deepEqual(judgeCamera({ permission: 'denied', request: 'denied', finalGranted: false }), []);
  assert.deepEqual(judgeCamera({ permission: 'prompt', request: 'denied', finalGranted: false }), []);
  assert.match(judgeCamera({ permission: 'denied', request: 'pending', finalGranted: undefined }).join(), /8 秒没有结果/);
  assert.match(judgeCamera({ permission: 'denied', request: 'pending', finalGranted: true }).join(), /拿到了摄像头/);
  assert.match(judgeCamera({ permission: 'denied', request: 'granted', finalGranted: true }).join(), /拿到了摄像头/);
  assert.match(judgeCamera({ permission: 'granted', request: 'denied', finalGranted: false }).join(), /已允许/);
});

test('[Z-497] ls-smoke 的判定：五件都对才过；缺哪一件报哪一条', () => {
  const ready: LogEvent = { kind: 'ready', at: 1, port: 40123, pid: 9 };
  const events: LogEvent[] = [ready, { kind: 'exit', at: 2, code: 0, signal: null }];
  const good: LsSmokeObservation = { parentPid: 1, endpointFound: true, origin: 'http://127.0.0.1:40123', windowUrl: 'http://127.0.0.1:40123/#/tasks', quitMs: 900, events, leftover: [] };
  assert.deepEqual(judgeLsSmoke(good), []);
  assert.match(judgeLsSmoke({ ...good, parentPid: 4242 }).join(), /不是 launchd/);
  assert.match(judgeLsSmoke({ ...good, events: [] }).join(), /没传到/);
  assert.match(judgeLsSmoke({ ...good, endpointFound: false }).join(), /调试口地址/);
  assert.match(judgeLsSmoke({ ...good, windowUrl: 'about:blank' }).join(), /没有停在本机服务上/);
  assert.match(judgeLsSmoke({ ...good, windowUrl: undefined }).join(), /没有页面/);
  assert.match(judgeLsSmoke({ ...good, quitMs: undefined }).join(), /没有退出/);
  assert.match(judgeLsSmoke({ ...good, events: [ready, { kind: 'exit', at: 2, code: null, signal: 'SIGKILL' }] }).join(), /退出码 0/);
  assert.match(judgeLsSmoke({ ...good, leftover: [77] }).join(), /还活着：77/);
});
