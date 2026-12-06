import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AUTH_LIMITS, newToken, tokenDigest, type Exchanged } from '../src/index.js';
import { authHarness, countingRandom, LAN, LOOPBACK } from './support.js';

const LOGIN = /^lgc_[A-Za-z0-9_-]{43}$/;

function exchanged(result: ReturnType<ReturnType<typeof authHarness>['auth']['exchangeLoginCode']>): Exchanged {
  if ('fail' in result) throw new Error(`换会话失败：${result.fail}`);
  return result;
}

test('[E-14] 令牌是前缀加 32 字节的 base64url（43 个字符）；摘要是 SHA-256，原文不留', () => {
  const random = countingRandom();
  const first = newToken('ses', random);
  assert.match(first, /^ses_[A-Za-z0-9_-]{43}$/);
  assert.notEqual(newToken('ses', random), first);
  assert.match(tokenDigest(first), /^[0-9a-f]{64}$/);
  assert.equal(tokenDigest('ses_abc'), '26f7c2f9ec1724b1968d13f8b0011dfec33046eda0cfa087c785fb10e944072c');
});

test('[E-14] 登录码一次有效、按时过期；换到的会话只在回环监听器上认，holder 取铸码时定的', async () => {
  const { auth, clock, recorder } = authHarness();
  const minted = auth.mintLoginCode('shell', 60_000);
  assert.match(minted.code, LOGIN);
  assert.equal(minted.expiresAt, clock.now() + 60_000);
  assert.deepEqual(auth.exchangeLoginCode(minted.code, LAN), { fail: 'wrong_listener' });
  const session = exchanged(auth.exchangeLoginCode(minted.code, LOOPBACK));
  assert.match(session.token, /^ses_[A-Za-z0-9_-]{43}$/);
  assert.match(session.sessionId, /^ssn_/);
  assert.equal(session.holder, 'shell');
  assert.deepEqual(auth.exchangeLoginCode(minted.code, LOOPBACK), { fail: 'invalid' }, '用过的码再用无效');
  assert.deepEqual(auth.authenticate(`${session.token}`, LOOPBACK), { kind: 'desktop', sessionId: session.sessionId, holder: 'shell' });
  assert.deepEqual(auth.authenticate(session.token, LAN), { fail: 'wrong_listener' });
  assert.deepEqual(recorder.drafts, [{
    type: 'api.session_created', provenance: 'observed', actor: { kind: 'user' }, scope: {}, data: { sessionId: session.sessionId, holder: 'shell', addr: '127.0.0.1' },
  }]);
  const late = auth.mintLoginCode('window', 60_000);
  await clock.advance(60_000);
  assert.deepEqual(auth.exchangeLoginCode(late.code, LOOPBACK), { fail: 'expired' });
});

test('[E-14] 启动口令当作第一个登录码：120 秒、一次，holder 是 window', async () => {
  const { auth, clock } = authHarness();
  const secret = auth.mintLoginCode('window', 1).code;
  const boot = `lgc_${'b'.repeat(43)}`;
  auth.registerBootSecret(boot);
  await clock.advance(AUTH_LIMITS.bootSecretTtlMs - 1);
  assert.equal(exchanged(auth.exchangeLoginCode(boot, LOOPBACK)).holder, 'window');
  assert.deepEqual(auth.exchangeLoginCode(secret, LOOPBACK), { fail: 'expired' });
  assert.throws(() => auth.registerBootSecret('lgc_short'), /启动口令/);
});

test('[E-14] 凭据：没带是 missing，认不出是 invalid，登出后是 revoked；设备令牌交给设备登记核对', () => {
  const { auth, devices, recorder } = authHarness();
  assert.deepEqual(auth.authenticate(undefined, LOOPBACK), { fail: 'missing' });
  assert.deepEqual(auth.authenticate('ses_nope', LOOPBACK), { fail: 'invalid' });
  assert.deepEqual(auth.authenticate('Basic abc', LOOPBACK), { fail: 'invalid' });
  const device = `dvt_${'d'.repeat(43)}`;
  devices.known.set(tokenDigest(device), { kind: 'device', deviceId: 'dev_01ARYZ6S41TSV4RRFFQ69G5FAV', scope: 'device' });
  assert.deepEqual(auth.authenticate(device, LAN), { kind: 'device', deviceId: 'dev_01ARYZ6S41TSV4RRFFQ69G5FAV', scope: 'device' });
  assert.deepEqual(auth.authenticate(`dvt_${'e'.repeat(43)}`, LAN), { fail: 'invalid' });
  const session = exchanged(auth.exchangeLoginCode(auth.mintLoginCode('window', 60_000).code, LOOPBACK));
  auth.endSession(session.sessionId, 'logout');
  assert.deepEqual(auth.authenticate(session.token, LOOPBACK), { fail: 'revoked' });
  assert.deepEqual(recorder.drafts.at(-1), {
    type: 'api.session_ended', provenance: 'observed', actor: { kind: 'user' }, scope: {}, data: { sessionId: session.sessionId, reason: 'logout' },
  });
  auth.endSession(session.sessionId, 'logout');
  assert.equal(recorder.types().filter((type) => type === 'api.session_ended').length, 1, '结束过的会话再结束不再写');
});

test('[E-14] 同一地址每分钟最多错 5 次登录码，超了 locked_out，一分钟后恢复', async () => {
  const { auth, clock } = authHarness();
  const good = auth.mintLoginCode('window', 600_000).code;
  for (let i = 0; i < AUTH_LIMITS.loginFailuresPerMinute; i += 1) assert.deepEqual(auth.exchangeLoginCode(`lgc_${'x'.repeat(43)}`, LOOPBACK), { fail: 'invalid' });
  assert.deepEqual(auth.exchangeLoginCode(good, LOOPBACK), { fail: 'locked_out' });
  assert.equal(exchanged(auth.exchangeLoginCode(good, { ...LOOPBACK, remoteAddr: '127.0.0.2' })).holder, 'window', '别的地址不受影响');
  const again = auth.mintLoginCode('window', 600_000).code;
  await clock.advance(60_000);
  assert.equal(exchanged(auth.exchangeLoginCode(again, LOOPBACK)).holder, 'window');
});

test('[E-14] 会话超过 16 个时挤掉最久没用、且没开着流的那个（evicted）', async () => {
  const { auth, clock, recorder } = authHarness();
  const sessions = [];
  for (let i = 0; i < AUTH_LIMITS.maxSessions; i += 1) {
    sessions.push(exchanged(auth.exchangeLoginCode(auth.mintLoginCode('window', 60_000).code, LOOPBACK)));
    await clock.advance(10);
  }
  const [oldest, second] = sessions;
  if (oldest === undefined || second === undefined) throw new Error('至少两个会话');
  auth.streamOpened(oldest.sessionId);
  auth.authenticate(second.token, LOOPBACK);
  exchanged(auth.exchangeLoginCode(auth.mintLoginCode('window', 60_000).code, LOOPBACK));
  const evicted = recorder.drafts.filter((draft) => draft.type === 'api.session_ended');
  assert.deepEqual(evicted.map((draft) => draft.data), [{ sessionId: sessions[2]?.sessionId, reason: 'evicted' }]);
  assert.deepEqual(evicted[0]?.actor, { kind: 'system', module: 'gateway' });
  assert.equal('kind' in auth.authenticate(oldest.token, LOOPBACK), true, '开着流的不挤');
});
