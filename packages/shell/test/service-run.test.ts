import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOOT_LOGIN_CODE_TTL_SEC, STARTING_STALL_MS, STOP_DEFAULT_GRACE_MS } from '@product/protocol';
import { MINT_REPLY_TIMEOUT_MS } from '../src/service-run.js';
import { READY } from './fakes.js';
import { BOOT, CODE, setup } from './service-run-rig.js';

test('启动：第一件事是把 boot 写进标准输入，口令只在这一行里', () => {
  const { proc, run } = setup();
  assert.deepEqual(proc.sent, [{ type: 'boot', v: 1, bootSecret: BOOT }]);
  assert.equal(proc.spec.args.some((arg) => arg.includes(BOOT)), false);
  assert.equal(JSON.stringify(proc.spec.env).includes(BOOT), false);
  assert.equal(run.isReady, false);
});

test('握手：starting 之后收到 ready，才算就绪；ready 带出端口、进程号，启动口令 120 秒内有效', () => {
  const { proc, run, time, seen } = setup();
  proc.say({ type: 'starting', phase: 'opening_journal' });
  proc.say({ type: 'starting', phase: 'listening' });
  assert.equal(seen.ready.length, 0);
  assert.equal(run.isReady, false);
  time.advance(2000);
  proc.say(READY);
  assert.equal(run.isReady, true);
  assert.deepEqual(seen.ready, [{ port: 40123, pid: 4243, apiVersion: 1, readyAt: time.now(), bootSecret: BOOT, bootSecretValidUntil: time.now() + BOOT_LOGIN_CODE_TTL_SEC * 1000 }]);
  proc.say(READY);
  assert.equal(seen.ready.length, 1, '重复的 ready 不再通知');
});

test('日志：不记启动口令、登录码、窗口地址，也不整行记 ready，只记端口和进程号', async () => {
  const { proc, run, log } = setup();
  proc.say({ type: 'starting', phase: 'assembling' });
  proc.say(READY);
  const minted = run.mintLoginCode();
  proc.say({ type: 'login_code', id: 1, code: CODE, expiresAt: 1 });
  await minted;
  proc.rawOut('{"type":"ready","v":1,"apiVersion":1,"port":1,"pid":1,"mode":"desktop","startedAt":1,"loginUrl":"http://127.0.0.1:1/#login=bad"}\n');
  proc.rawOut(`not json ${CODE}\n`);
  assert.equal(log.text.includes(BOOT), false);
  assert.equal(log.text.includes(CODE), false);
  assert.equal(log.text.includes('#login'), false);
  assert.equal(log.text.includes('apiVersion'), false);
  assert.match(log.text, /本机服务就绪：port=40123 pid=4243/);
});

test('卡死：启动时 30 秒内没有任何新行，结束进程；每来一行重新数', async () => {
  const { proc, run, time } = setup();
  time.advance(STARTING_STALL_MS - 1000);
  proc.say({ type: 'starting', phase: 'opening_journal' });
  time.advance(STARTING_STALL_MS - 1000);
  assert.deepEqual(proc.kills, []);
  time.advance(1000);
  assert.deepEqual(proc.kills, ['SIGKILL']);
  const end = await run.ended;
  assert.equal(end.stalled, true);
  assert.equal(end.reachedReady, false);
});

test('卡死：ready 之后不再数；进程起来以后很久没有输出也不算卡死', () => {
  const { proc, time } = setup();
  proc.say(READY);
  time.advance(10 * STARTING_STALL_MS);
  assert.deepEqual(proc.kills, []);
});

test('登录码：按 id 对应回复；回复晚于时限、服务退出、还没就绪都会拒绝', async () => {
  const { proc, run, time } = setup();
  await assert.rejects(run.mintLoginCode(), /不在运行/);
  proc.say(READY);
  const a = run.mintLoginCode();
  const b = run.mintLoginCode('shell', 30);
  assert.deepEqual(proc.sent.slice(1), [{ type: 'mint_login_code', id: 1, holder: 'window' }, { type: 'mint_login_code', id: 2, holder: 'shell', ttlSec: 30 }]);
  proc.say({ type: 'login_code', id: 2, code: `lgc_${'D'.repeat(43)}`, expiresAt: 22 });
  proc.say({ type: 'login_code', id: 9, code: CODE, expiresAt: 9 });
  assert.deepEqual(await b, { code: `lgc_${'D'.repeat(43)}`, expiresAt: 22 });
  time.advance(MINT_REPLY_TIMEOUT_MS);
  await assert.rejects(a, /没有回登录码/);
  const c = run.mintLoginCode();
  proc.exit({ code: 1, signal: null });
  await assert.rejects(c, /已退出/);
});

test('停止：发 stop（默认宽限 10 秒），宽限到了还没退出就强制结束；退出得早就不杀', async () => {
  const { proc, run, time } = setup();
  proc.say(READY);
  const ending = run.stop('user');
  assert.deepEqual(proc.sent.at(-1), { type: 'stop', reason: 'user', graceMs: STOP_DEFAULT_GRACE_MS });
  time.advance(STOP_DEFAULT_GRACE_MS - 1);
  assert.deepEqual(proc.kills, []);
  time.advance(1);
  assert.deepEqual(proc.kills, ['SIGKILL']);
  const end = await ending;
  assert.equal(end.stopRequested, true);
  assert.equal(end.signal, 'SIGKILL');

  const second = setup();
  second.proc.say(READY);
  const quick = second.run.stop('shell', 3000);
  assert.deepEqual(second.proc.sent.at(-1), { type: 'stop', reason: 'shell', graceMs: 3000 });
  second.proc.exit({ code: 0, signal: null });
  assert.equal((await quick).exitCode, 0);
  second.time.advance(60_000);
  assert.deepEqual(second.proc.kills, []);
});

test('登录码：迟到、重复、从没要过的回复都只记一行“没人要”，不记登录码原文、不结束进程，之后照常铸码', async () => {
  const { proc, run, time, log } = setup();
  proc.say(READY);
  const late = run.mintLoginCode();
  time.advance(MINT_REPLY_TIMEOUT_MS);
  await assert.rejects(late, /没有回登录码/);
  proc.say({ type: 'login_code', id: 1, code: CODE, expiresAt: 1 });
  const answered = run.mintLoginCode();
  proc.say({ type: 'login_code', id: 2, code: CODE, expiresAt: 2 });
  assert.deepEqual(await answered, { code: CODE, expiresAt: 2 });
  proc.say({ type: 'login_code', id: 2, code: CODE, expiresAt: 2 });
  proc.say({ type: 'login_code', id: 99, code: CODE, expiresAt: 99 });
  assert.equal(log.text.split('\n').filter((line) => line.includes('收到没人要的登录码回复，已忽略')).length, 3);
  assert.equal(log.text.includes(CODE), false);
  assert.deepEqual(proc.kills, []);
  assert.equal(run.isReady, true);
  const next = run.mintLoginCode();
  assert.deepEqual(proc.sent.at(-1), { type: 'mint_login_code', id: 3, holder: 'window' });
  proc.say({ type: 'login_code', id: 3, code: CODE, expiresAt: 3 });
  assert.deepEqual(await next, { code: CODE, expiresAt: 3 });
});
