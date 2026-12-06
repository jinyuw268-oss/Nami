import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostAllowed, lanHosts, loopbackHosts, originAllowed, RATE_LIMITS, RateLimiter } from '../src/index.js';

test('[E-14] Host 白名单（08 第 5.2 节）：回环只认 127.0.0.1 与 localhost 加端口；局域网认本机私有地址与主机名加端口；不分大小写，端口要一致', () => {
  const loopback = loopbackHosts(4100);
  assert.deepEqual(loopback, ['127.0.0.1:4100', 'localhost:4100']);
  assert.equal(hostAllowed('LOCALHOST:4100', loopback), true);
  assert.equal(hostAllowed('127.0.0.1:4101', loopback), false);
  assert.equal(hostAllowed('127.0.0.1', loopback), false);
  assert.equal(hostAllowed('evil.example:4100', loopback), false);
  assert.equal(hostAllowed(undefined, loopback), false);
  const lan = lanHosts(4200, ['192.168.1.10', '10.0.0.5'], 'Jasons-Mac');
  assert.deepEqual(lan, ['192.168.1.10:4200', '10.0.0.5:4200', 'jasons-mac:4200']);
  assert.equal(hostAllowed('jasons-mac:4200', lan), true);
  assert.equal(hostAllowed('jasons-mac.local:4200', lan), false, '平台清单没给 Bonjour 名的取法：只认 os.hostname()');
});

test('[E-14] 08 的 D-16（Z-281）：局域网白名单加 Bonjour 名——平台清单那条命令的输出去掉首尾空白加 .local；重复的合并，输出是空的就不加', () => {
  const lan = lanHosts(4200, ['192.168.1.10'], 'Jasons-MacBook-Pro.local', ' Jasons-MBP\n');
  assert.deepEqual(lan, ['192.168.1.10:4200', 'jasons-macbook-pro.local:4200', 'jasons-mbp.local:4200']);
  assert.equal(hostAllowed('Jasons-MBP.local:4200', lan), true);
  assert.equal(hostAllowed('other.local:4200', lan), false, '不是 *.local 一律放行');
  assert.deepEqual(lanHosts(4200, [], 'jasons-mbp.local', 'Jasons-MBP'), ['jasons-mbp.local:4200']);
  assert.deepEqual(lanHosts(4200, [], 'jasons-mbp', ' \n'), ['jasons-mbp:4200']);
});

test('[E-14] Origin（08 第 5.2 节）：不带放行；带了必须是 http:// 加白名单里的 Host；null 与别的来源都拒绝', () => {
  const loopback = loopbackHosts(4100);
  assert.equal(originAllowed(undefined, loopback), true);
  assert.equal(originAllowed('http://127.0.0.1:4100', loopback), true);
  assert.equal(originAllowed('http://LOCALHOST:4100', loopback), true);
  assert.equal(originAllowed('https://127.0.0.1:4100', loopback), false);
  assert.equal(originAllowed('null', loopback), false);
  assert.equal(originAllowed('http://evil.example', loopback), false);
  assert.equal(originAllowed('http://127.0.0.1:4100/', loopback), false);
});

test('[E-14] 请求率（08 第 5.3 节）：令牌桶按凭据或地址；突发用完回 retryAfterMs，按速率补回；写命令另有一只桶', () => {
  const limiter = new RateLimiter();
  const at = 1_000_000;
  const anon = { addr: '192.168.1.20' };
  for (let i = 0; i < RATE_LIMITS.anonymous.burst; i += 1) assert.deepEqual(limiter.request(anon, false, at), { ok: true });
  assert.deepEqual(limiter.request(anon, false, at), { ok: false, retryAfterMs: 50 });
  assert.deepEqual(limiter.request({ addr: '192.168.1.21' }, false, at), { ok: true }, '别的地址各算各的');
  assert.deepEqual(limiter.request(anon, false, at + 50), { ok: true });
  const device = { addr: '192.168.1.20', principal: 'dev_01ARYZ6S41TSV4RRFFQ69G5FAV' };
  for (let i = 0; i < RATE_LIMITS.deviceWrite.burst; i += 1) assert.deepEqual(limiter.request(device, true, at), { ok: true });
  assert.deepEqual(limiter.request(device, true, at), { ok: false, retryAfterMs: 200 });
  assert.deepEqual(limiter.request(device, false, at), { ok: true }, '读请求不受写命令那只桶限制');
  const desktop = { addr: '127.0.0.1', principal: 'ssn_01ARYZ6S41TSV4RRFFQ69G5FAV', desktop: true };
  for (let i = 0; i < RATE_LIMITS.desktop.burst; i += 1) assert.equal(limiter.request(desktop, false, at).ok, true);
  assert.equal(limiter.request(desktop, false, at).ok, false);
});

test('[E-14] 认证失败每地址每分钟 30 次，超了这个地址 60 秒内一律 rate_limited', () => {
  const limiter = new RateLimiter();
  const at = 5_000_000;
  for (let i = 0; i < RATE_LIMITS.authFailuresPerMinute - 1; i += 1) limiter.authFailed('10.0.0.9', at + i);
  assert.deepEqual(limiter.authBlocked('10.0.0.9', at + 100), { ok: true });
  limiter.authFailed('10.0.0.9', at + 100);
  assert.deepEqual(limiter.authBlocked('10.0.0.9', at + 100), { ok: false, retryAfterMs: 60_000 });
  assert.deepEqual(limiter.authBlocked('10.0.0.9', at + 30_100), { ok: false, retryAfterMs: 30_000 });
  assert.deepEqual(limiter.authBlocked('10.0.0.8', at + 100), { ok: true });
  assert.deepEqual(limiter.authBlocked('10.0.0.9', at + 60_100), { ok: true });
});
