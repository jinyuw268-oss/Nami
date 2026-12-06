import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '@product/client';
import type { CommandResult } from '@product/protocol';
import { isPushLate, PUSH_LATE_MS } from '../src/store/store.js';
import { toyEvent } from './support/toyWorld.js';
import { cmdId, started } from './support/storeHarness.js';
// Section 3.3: Orders not to be optimistically updated.pending Registered, returned seq We'll catch up and leave.pending Lee, push five seconds without catching up.

test('[E-01] 命令：不做乐观更新——发出后只在 pending 里登记，世界原样；返回的 seq 追上了才撤', async () => {
  const h = await started();
  const outcome = h.store.send('session.end', {}, 'chat-send');
  assert.equal(h.client.sent.length, 1);
  assert.equal(h.client.sent[0]?.commandId, cmdId(1), '幂等键在第一次发送前就生成了');
  h.env.runFrame();
  let snap = h.store.getSnapshot();
  assert.deepEqual(Object.keys(snap.local.pending), [cmdId(1)]);
  assert.equal(snap.local.pending[cmdId(1)]?.control, 'chat-send');
  assert.equal(snap.local.pending[cmdId(1)]?.sentAt, 1_000_000);
  assert.equal(snap.world.events, 2, '世界没动');
  h.client.sent[0]?.resolve({ commandId: cmdId(1), status: 'applied', seq: 4, events: [4] });
  assert.deepEqual(await outcome, { ok: true, result: { commandId: cmdId(1), status: 'applied', seq: 4, events: [4] } });
  h.env.runFrame();
  snap = h.store.getSnapshot();
  assert.equal(snap.local.pending[cmdId(1)]?.resultSeq, 4, '还在等推送追上第 4 条');
  h.stream.emit({ kind: 'event', event: toyEvent(3) });
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().local.pending[cmdId(1)]?.resultSeq, 4);
  h.stream.emit({ kind: 'event', event: toyEvent(4) });
  h.env.runFrame();
  assert.deepEqual(h.store.getSnapshot().local.pending, {}, '推送追上了才撤掉');
});

test('[E-01] 命令返回时推送已经追上：马上撤', async () => {
  const h = await started();
  const outcome = h.store.send('session.end', {}, 'c');
  h.client.sent[0]?.resolve({ commandId: cmdId(1), status: 'applied', seq: 2 });
  await outcome;
  h.env.runFrame();
  assert.deepEqual(h.store.getSnapshot().local.pending, {});
});

test('[E-01] accepted 且没有 seq：结果以之后的事件为准，不再是“提交中”，返回值里能看到 accepted', async () => {
  const h = await started();
  const outcome = h.store.send('session.end', {}, 'c');
  const result: CommandResult = { commandId: cmdId(1), status: 'accepted' };
  h.client.sent[0]?.resolve(result);
  assert.deepEqual(await outcome, { ok: true, result });
  h.env.runFrame();
  assert.deepEqual(h.store.getSnapshot().local.pending, {});
});

test('[E-01] 命令失败：outcome 带错误，pending 里留着错误给按钮下方显示；同一个控件下次操作时清掉', async () => {
  const h = await started();
  const failed = h.store.send('session.end', {}, 'chat-send');
  const error = new ApiError({ code: 'task.invalid_state', status: 409, message: '状态刚变了', retryable: false });
  h.client.sent[0]?.reject(error);
  assert.deepEqual(await failed, { ok: false, error });
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().local.pending[cmdId(1)]?.error, error);
  const retry = h.store.send('session.end', {}, 'chat-send');
  h.env.runFrame();
  assert.deepEqual(Object.keys(h.store.getSnapshot().local.pending), [cmdId(2)], '旧的错误清掉了');
  h.client.sent[1]?.resolve({ commandId: cmdId(2), status: 'accepted' });
  await retry;
});

test('[E-01] 别的控件的错误不被清掉', async () => {
  const h = await started();
  const a = h.store.send('session.end', {}, 'a');
  h.client.sent[0]?.reject(new ApiError({ code: 'x', status: 409, message: 'm', retryable: false }));
  await a;
  const b = h.store.send('session.end', {}, 'b');
  h.env.runFrame();
  assert.deepEqual(Object.keys(h.store.getSnapshot().local.pending).sort(), [cmdId(1), cmdId(2)]);
  h.client.sent[1]?.resolve({ commandId: cmdId(2), status: 'accepted' });
  await b;
});

test('[E-01] 命令抛的不是 ApiError：是缺陷，send 照常拒绝', async () => {
  const h = await started();
  const outcome = h.store.send('session.end', {}, 'c');
  h.client.sent[0]?.reject(new TypeError('bug'));
  await assert.rejects(outcome, TypeError);
});

test('[E-02] 推送 5 秒还没追上命令的 seq：到点画一帧，isPushLate 为真；追上后又为假', async () => {
  const h = await started();
  const outcome = h.store.send('session.end', {}, 'c');
  h.client.sent[0]?.resolve({ commandId: cmdId(1), status: 'applied', seq: 9 });
  await outcome;
  h.env.runFrame();
  assert.equal(isPushLate(h.store.getSnapshot(), cmdId(1)), false);
  assert.equal(h.env.nextTimerIn(), PUSH_LATE_MS, '只为这个边界设一个定时器');
  h.env.advance(PUSH_LATE_MS);
  h.env.runFrame();
  assert.equal(isPushLate(h.store.getSnapshot(), cmdId(1)), true);
  assert.equal(h.env.pendingTimers, 0);
  for (let seq = 3; seq <= 9; seq += 1) h.stream.emit({ kind: 'event', event: toyEvent(seq) });
  h.env.runFrame();
  assert.equal(isPushLate(h.store.getSnapshot(), cmdId(1)), false);
});
