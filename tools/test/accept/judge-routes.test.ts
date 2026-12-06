import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judgeCrossSite, judgeDeviceScope, judgeForged, judgeNoCredentials, type Reply } from '../../accept/judge/routes.js';

const reply = (label: string, status: number, code?: string, headers: Record<string, string> = {}): Reply => ({ label, status, code, headers });

test('[1-13] 不带凭据：每条非公开路由都要有回应，且都是 401 unauthenticated', () => {
  const names = ['whoami', 'task.create'];
  assert.deepEqual(judgeNoCredentials(names, [reply('whoami', 401, 'unauthenticated'), reply('task.create', 401, 'unauthenticated')]), []);
  const problems = judgeNoCredentials(names, [reply('whoami', 200), reply('task.create', 403, 'bad_host')]);
  assert.equal(problems.length, 2);
  assert.match(problems[0] ?? '', /whoami.*200/);
  assert.match(problems[1] ?? '', /task\.create.*403/);
  assert.match(judgeNoCredentials(names, [reply('whoami', 401, 'unauthenticated')]).join('\n'), /没有试.*task\.create/);
  assert.match(judgeNoCredentials([], []).join('\n'), /一条路由都没试/);
});

test('[ST-1.1] 伪造 Host 要 403 bad_host、伪造 Origin 要 403 bad_origin，任何一次 2xx 都是问题', () => {
  assert.deepEqual(judgeForged([reply('host:whoami', 403, 'bad_host'), reply('origin:whoami', 403, 'bad_origin')]), []);
  assert.match(judgeForged([reply('host:whoami', 401, 'unauthenticated')]).join('\n'), /host:whoami.*bad_host/);
  assert.match(judgeForged([reply('origin:whoami', 200)]).join('\n'), /origin:whoami.*200/);
  assert.match(judgeForged([]).join('\n'), /没有试/);
});

test('[ST-1.10] 跨站的原始请求：不回跨域头、不设 Cookie、表单提交被拒', () => {
  const good = [
    reply('preflight:whoami', 403, 'bad_origin'),
    reply('form:task.create', 415, 'unsupported_media_type'),
    reply('cross-origin-with-token:whoami', 403, 'bad_origin'),
  ];
  assert.deepEqual(judgeCrossSite(good), []);
  const bad = judgeCrossSite([
    reply('preflight:whoami', 204, undefined, { 'access-control-allow-origin': '*' }),
    reply('form:task.create', 200, undefined, { 'set-cookie': 'a=b' }),
    reply('cross-origin-with-token:whoami', 200),
  ]);
  assert.ok(bad.some((p) => /跨域头/.test(p)));
  assert.ok(bad.some((p) => /Cookie/.test(p)));
  assert.ok(bad.some((p) => /form:task\.create.*200/.test(p)));
  assert.ok(bad.some((p) => /cross-origin-with-token.*200/.test(p)));
  assert.match(judgeCrossSite([]).join('\n'), /没有试/);
});

test('[ST-1.1] 设备会话调只限桌面的路由：每条都是 403 insufficient_scope；对照的设备路由要 200，否则说明令牌本身无效', () => {
  const names = ['devices.list', 'settings.set'];
  const control = reply('control:whoami', 200);
  const good = [reply('device:devices.list', 403, 'insufficient_scope'), reply('device:settings.set', 403, 'insufficient_scope'), control];
  assert.deepEqual(judgeDeviceScope(names, good), []);
  const bad = judgeDeviceScope(names, [reply('device:devices.list', 200), reply('device:settings.set', 401, 'unauthenticated'), control]);
  assert.match(bad[0] ?? '', /devices\.list.*200/);
  assert.match(bad[1] ?? '', /settings\.set.*401/);
  assert.match(judgeDeviceScope(names, [reply('device:devices.list', 403, 'insufficient_scope'), control]).join('\n'), /没有试.*settings\.set/);
  assert.match(judgeDeviceScope(names, good.slice(0, 2)).join('\n'), /对照/);
  assert.match(judgeDeviceScope(names, [...good.slice(0, 2), reply('control:whoami', 401, 'unauthenticated')]).join('\n'), /对照.*401/);
  assert.match(judgeDeviceScope([], []).join('\n'), /一条路由都没试/);
});
