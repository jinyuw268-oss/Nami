// Visit log (Section 1.1 of 08) and api.auth_rejected Merged (5.4): false clock advance minutes, log lines and draft events per article.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Principal } from '@product/contracts';
import type { ApiAuthRejectedData, JsonValue } from '@product/protocol';
import { FakeClock } from '@product/testkit';
import { AccessLog, emitAuthRejected, MinuteBatch, type AccessEntry } from '../src/index.js';
import { MemoryLog, Recorder } from './support.js';

const DEVICE: Principal = { kind: 'device', deviceId: 'dev_01ARYZ6S41TSV4RRFFQ69G5FAV', scope: 'device' };

function harness(): { clock: FakeClock; log: MemoryLog; recorder: Recorder; access: AccessLog; flush(): void } {
  const clock = new FakeClock();
  const log = new MemoryLog();
  const recorder = new Recorder();
  const merged = new MinuteBatch<Readonly<Record<string, JsonValue>>>(clock, (entries, windowStart) => {
    for (const { value, count } of entries) log.info('access', { ...value, count, windowStart });
  });
  const rejections = new MinuteBatch<Omit<ApiAuthRejectedData, 'count'>>(clock, (entries) => emitAuthRejected(recorder, entries));
  return {
    clock, log, recorder, access: new AccessLog({ log, record: recorder, merged, rejections }),
    flush: () => {
      merged.flush();
      rejections.flush();
    },
  };
}

const entry = (extra: Partial<AccessEntry>): AccessEntry => ({ listener: 'loopback', method: 'GET', path: '/api/v1/tasks', status: 200, ms: 3, addr: '127.0.0.1', ...extra });

test('[E-14] 每个请求回应后一行：监听器、凭据种类和设备标识、方法、路由名、路径、状态码、错误码、耗时；表外的路由记 unmatched', () => {
  const { log, recorder, access } = harness();
  access.record(entry({ route: 'task.list', principal: DEVICE, listener: 'lan_plain' }));
  access.record(entry({ path: '/nope', status: 404, code: 'not_found', principal: DEVICE }));
  assert.deepEqual(log.lines, [
    { level: 'info', msg: 'access', fields: { listener: 'lan', credential: 'device', method: 'GET', route: 'task.list', path: '/api/v1/tasks', status: 200, ms: 3, deviceId: DEVICE.deviceId } },
    { level: 'info', msg: 'access', fields: { listener: 'loopback', credential: 'device', method: 'GET', route: 'unmatched', path: '/nope', status: 404, ms: 3, deviceId: DEVICE.deviceId, code: 'not_found' } },
  ]);
  assert.deepEqual(recorder.drafts, []);
});

test('[E-14] 高频成功请求按路由每分钟合并一行带次数；第 2 至 7 步拒绝的按地址和错误码合并；分钟到点自己交出', async () => {
  const { clock, log, access } = harness();
  const start = clock.now();
  for (let i = 0; i < 3; i += 1) access.record(entry({ route: 'blob.get', path: `/api/v1/blobs/${i}` }));
  access.record(entry({ status: 403, code: 'bad_origin' }));
  access.record(entry({ status: 403, code: 'bad_origin' }));
  access.record(entry({ route: 'blob.get', status: 404, code: 'blob.not_found' }));
  assert.equal(log.lines.length, 1, '失败的 blob.get 照常单独一行');
  await clock.advance(60_000);
  assert.deepEqual(log.lines.slice(1).map((line) => line.fields), [
    { listener: 'loopback', route: 'blob.get', status: 200, count: 3, windowStart: start },
    { listener: 'loopback', code: 'bad_origin', status: 403, count: 2, windowStart: start },
  ]);
});

test('[E-14] api.auth_rejected：同一来源同一原因每分钟一条带次数；每分钟最多 30 条，余下的并成一条不带地址的汇总', () => {
  const { recorder, access, flush } = harness();
  for (let i = 0; i < 32; i += 1) access.record(entry({ route: 'task.list', status: 401, code: 'unauthenticated', reason: 'invalid', addr: `127.0.0.${i + 1}` }));
  access.record(entry({ route: 'task.list', status: 401, code: 'unauthenticated', reason: 'invalid', addr: '127.0.0.1' }));
  flush();
  const data = recorder.drafts.map((draft) => draft.data);
  assert.equal(data.length, 31);
  assert.deepEqual(data[0], { route: 'task.list', reason: 'invalid_credential', addr: '127.0.0.1', listener: 'loopback', count: 2 });
  assert.deepEqual(data[30], { route: 'task.list', reason: 'invalid_credential', listener: 'loopback', count: 2 });
  assert.ok(recorder.drafts.every((draft) => draft.type === 'api.auth_rejected'));
});

test('[E-14] 哪些算认证被拒：Host、Origin、凭据、权限、锁定；凭据有效时的请求太频繁、领域错误不算', () => {
  const { recorder, access, flush } = harness();
  const cases: [Partial<AccessEntry>, string | undefined][] = [
    [{ code: 'bad_host' }, 'bad_host'], [{ code: 'unauthenticated', reason: 'missing' }, 'missing_credential'],
    [{ code: 'unauthenticated', reason: 'revoked' }, 'revoked'], [{ code: 'credential_not_allowed_here' }, 'wrong_listener'],
    [{ code: 'insufficient_scope', principal: DEVICE }, 'insufficient_scope'], [{ code: 'locked_out' }, 'rate_limited'],
    [{ code: 'rate_limited' }, 'rate_limited'], [{ code: 'rate_limited', principal: DEVICE }, undefined], [{ code: 'task.not_found' }, undefined],
  ];
  for (const [i, [extra]] of cases.entries()) access.record(entry({ status: 403, addr: `127.0.1.${i}`, ...extra }));
  flush();
  assert.deepEqual(recorder.drafts.map((draft) => (typeof draft.data === 'object' && draft.data !== null && 'reason' in draft.data ? draft.data.reason : undefined)),
    cases.map(([, reason]) => reason).filter((reason) => reason !== undefined));
});
