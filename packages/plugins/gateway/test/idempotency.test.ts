import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeClock } from '@product/testkit';
import type { EventDraft } from '@product/protocol';
import { API_HEADERS, fingerprintOf, IDEMPOTENCY_LIMITS, IdempotencyTable, rebuildIdempotency, type ApiResponse, type Begun } from '../src/index.js';
import { FakeHost } from './fake-host.js';

const OK: ApiResponse = { status: 200, headers: {}, body: { commandId: 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAV', status: 'applied', seq: 5 } };

test('[E-14] 请求指纹：方法、路径和规范化的请求体；键的顺序不影响，内容不同就不同', () => {
  assert.equal(fingerprintOf('POST', '/api/v1/tasks', { a: 1, b: 2 }), fingerprintOf('POST', '/api/v1/tasks', { b: 2, a: 1 }));
  assert.notEqual(fingerprintOf('POST', '/api/v1/tasks', { a: 1 }), fingerprintOf('POST', '/api/v1/tasks', { a: 2 }));
  assert.notEqual(fingerprintOf('POST', '/api/v1/tasks', {}), fingerprintOf('PUT', '/api/v1/tasks', {}));
});

test('[E-14] 08 第 7.2 节：同键同指纹回放（replayed: true），同键不同指纹 reused，按凭据分开；5xx 不记', async () => {
  const clock = new FakeClock();
  const table = new IdempotencyTable(clock);
  const first = table.begin('ssn_a', 'cmd_1', 'f1');
  assert.equal(first.kind, 'new');
  if (first.kind !== 'new') return;
  first.finish(OK);
  assert.deepEqual(table.begin('ssn_a', 'cmd_1', 'f1'), { kind: 'replay', response: { ...OK, body: { ...OK.body as object, replayed: true } } });
  assert.deepEqual(table.begin('ssn_a', 'cmd_1', 'f2'), { kind: 'reused' });
  assert.equal(table.begin('dev_b', 'cmd_1', 'f1').kind, 'new', '别的凭据各算各的');
  const failed = table.begin('ssn_a', 'cmd_2', 'f1');
  if (failed.kind !== 'new') throw new Error('应是新请求');
  failed.finish({ status: 503, headers: {}, body: { error: { code: 'service_unavailable', message: '停止中', retryable: true } } });
  assert.equal(table.begin('ssn_a', 'cmd_2', 'f1').kind, 'new', '5xx 不记，重试当新请求');
  await clock.advance(IDEMPOTENCY_LIMITS.retainMs);
  assert.equal(table.begin('ssn_a', 'cmd_1', 'f1').kind, 'new', '过了保留期当新请求');
});

test('[E-14] 处理中：同键同指纹等它，最多 10 秒；等到就回放，等不到给 undefined（由调用方回 409 command_in_progress）', async () => {
  const clock = new FakeClock();
  const table = new IdempotencyTable(clock);
  const first = table.begin('ssn_a', 'cmd_1', 'f1');
  if (first.kind !== 'new') throw new Error('应是新请求');
  const second = table.begin('ssn_a', 'cmd_1', 'f1');
  if (second.kind !== 'running') throw new Error('应在处理中');
  const waited = second.wait();
  first.finish(OK);
  assert.equal((await waited)?.status, 200);
  const slow = table.begin('ssn_a', 'cmd_3', 'f1');
  if (slow.kind !== 'new') throw new Error('应是新请求');
  const again = table.begin('ssn_a', 'cmd_3', 'f1');
  if (again.kind !== 'running') throw new Error('应在处理中');
  const timedOut = again.wait();
  await clock.advance(IDEMPOTENCY_LIMITS.waitMs);
  assert.equal(await timedOut, undefined);
});

test('[E-14] 最多 2 万条，满了淘汰最旧的已完成项', () => {
  const clock = new FakeClock();
  const table = new IdempotencyTable(clock, { maxEntries: 2 });
  for (const key of ['cmd_1', 'cmd_2', 'cmd_3']) {
    const entry = table.begin('ssn_a', key, 'f');
    if (entry.kind === 'new') entry.finish(OK);
  }
  assert.equal(table.begin('ssn_a', 'cmd_1', 'f').kind, 'new');
  assert.equal(table.begin('ssn_a', 'cmd_3', 'f').kind, 'replay');
  assert.equal(IDEMPOTENCY_LIMITS.maxEntries, 20_000);
});

const CMD_DEV = 'cmd_01ARYZ6S41TSV4RRFFQ69G5FA1';
const CMD_DESK = 'cmd_01ARYZ6S41TSV4RRFFQ69G5FA2';
const CMD_OLD = 'cmd_01ARYZ6S41TSV4RRFFQ69G5FA3';
const PHONE = 'dev_01ARYZ6S41TSV4RRFFQ69G5FAV';

function draft(actor: EventDraft['actor']): EventDraft {
  return { type: 'task.created', provenance: 'observed', actor, scope: {}, data: {} };
}

test('[E-14] 08 第 7.2 节第 7 条：重启后从记录重建——24 小时内带 commandId 的事件按键回放 seq、events，replayed: true；设备的只认那台设备', async () => {
  const clock = new FakeClock();
  const host = new FakeHost(clock);
  await host.journal.append([draft({ kind: 'user', commandId: CMD_OLD })]);
  await clock.advance(IDEMPOTENCY_LIMITS.retainMs + 1);
  await host.journal.append([draft({ kind: 'user', deviceId: PHONE, commandId: CMD_DEV }), draft({ kind: 'user', deviceId: PHONE, commandId: CMD_DEV })]);
  await host.journal.append([draft({ kind: 'user', commandId: CMD_DESK }), draft({ kind: 'system', module: 'gateway' })]);
  const table = new IdempotencyTable(clock);
  await rebuildIdempotency(host, table, clock);
  const replay = (commandId: string, seq: number, events: number[]): Begun => ({
    kind: 'replay', response: { status: 200, headers: API_HEADERS, body: { commandId, status: 'applied', seq, events, replayed: true } },
  });
  assert.deepEqual(table.begin(PHONE, CMD_DEV, 'f1'), replay(CMD_DEV, 3, [2, 3]));
  assert.deepEqual(table.begin('ssn_01ARYZ6S41TSV4RRFFQ69G5FAV', CMD_DESK, 'f1'), replay(CMD_DESK, 4, [4]), '重启后桌面会话都是新的：桌面发的按任一桌面会话认');
  assert.equal(table.begin('dev_01ARYZ6S41TSV4RRFFQ69G5FAW', CMD_DEV, 'f1').kind, 'new', '别的设备不认');
  assert.equal(table.begin('ssn_01ARYZ6S41TSV4RRFFQ69G5FAV', CMD_OLD, 'f1').kind, 'new', '超过保留期的不重建');
  assert.deepEqual(table.begin(PHONE, CMD_DEV, 'f2'), { kind: 'reused' }, '回放过一次就记下指纹，换内容是 reused');
});

test('[E-14] 记录是空的：重建什么也不做，也不等', async () => {
  const clock = new FakeClock();
  const table = new IdempotencyTable(clock);
  await rebuildIdempotency(new FakeHost(clock), table, clock);
  assert.equal(table.begin('ssn_a', CMD_DESK, 'f1').kind, 'new');
});
