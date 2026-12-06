import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STDIN_CLOSED_EXIT_MS, STOP_DEFAULT_GRACE_MS } from '@product/protocol';
import { CODE, rig, settle, shape } from './support.js';

test('[08 第 9.4 节] 单独运行：login 铸造新的登录码（10 分钟）并把地址打印到终端；ready 之前提示还没就绪', async () => {
  const { channel, notices, mints, written } = rig('standalone');
  channel.feed('login\n');
  assert.deepEqual(mints, []);
  assert.ok(notices.some((text) => text.includes('还没就绪')));
  channel.startup.ready({ apiVersion: 1, port: 52311, pid: 1, startedAt: 1, firstLoginCode: CODE });
  notices.length = 0;
  channel.feed('login\r\n');
  await settle();
  assert.deepEqual(mints, [{ holder: 'window', ttlMs: 600_000 }]);
  assert.deepEqual(notices, [`登录地址：http://127.0.0.1:52311/#login=${CODE}`]);
  assert.deepEqual(written().map((message) => message.type), ['ready'], '终端命令不写管道');
});

test('[08 第 9.4 节] 单独运行：stop 请求用户停止；不认识的命令打印提示并报告问题；确认在等时终端行是答案', async () => {
  const { channel, notices, stops, problems } = rig('standalone');
  channel.feed('restart\n');
  assert.equal(problems.length, 1);
  assert.deepEqual(problems[0], { kind: 'unknown_command' });
  assert.ok(notices.some((text) => text.includes('login') && text.includes('stop')));
  const outcome = channel.ownerConfirm({ title: '清空全部历史', body: [], level: 'highest' });
  channel.feed('stop\n');
  assert.deepEqual(shape(await outcome), { kind: 'declined', hasId: true });
  assert.deepEqual(stops, [], '那一行是对确认的回答，不当作 stop');
  channel.feed('stop\n');
  assert.deepEqual(stops, [{ reason: 'user', graceMs: STOP_DEFAULT_GRACE_MS }]);
});

test('[08 第 9.4 节] 单独运行没有终端：输入一概忽略，确认回 unavailable；输入关闭也不会停服务', async () => {
  const { channel, stops, problems, clock } = rig('standalone', { hasTerminal: false });
  channel.feed('stop\n');
  channel.inputClosed();
  await clock.advance(STDIN_CLOSED_EXIT_MS * 2);
  assert.deepEqual([stops, problems], [[], []]);
  assert.deepEqual(shape(await channel.ownerConfirm({ title: 't', body: [], level: 'high' })), { kind: 'unavailable', hasId: true });
});

test('[08 第 9.4 节] 单独运行有终端：输入关闭（Ctrl-D）不停服务，等着的确认按拒绝结束', async () => {
  const { channel, stops, clock } = rig('standalone');
  const outcome = channel.ownerConfirm({ title: 't', body: [], level: 'high' });
  channel.inputClosed();
  assert.deepEqual(shape(await outcome), { kind: 'declined', hasId: true });
  await clock.advance(STDIN_CLOSED_EXIT_MS * 2);
  assert.deepEqual(stops, []);
});

test('[CR-06] 单独运行没有口令关口：awaitBoot 是程序错误', () => {
  assert.throws(() => rig('standalone').channel.awaitBoot(), /桌面/);
});
