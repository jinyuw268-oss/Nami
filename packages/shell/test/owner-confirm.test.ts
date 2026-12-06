import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { OwnerConfirmRequest } from '@product/protocol';
import { confirmSpecFor, OwnerConfirmCoordinator } from '../src/owner-confirm.js';
import { MemoryLog, TestTime } from './fakes.js';
import { FakeDialogs, FakeService, flush } from './fake-dialogs.js';

function req(over: Partial<OwnerConfirmRequest> = {}): OwnerConfirmRequest {
  return { type: 'owner_confirm', id: 'c1', title: '清空全部历史', body: ['这会删掉全部执行记录。', '路径 data/x'], level: 'normal', expiresAt: 1_790_000_000_000 + 300_000, ...over };
}

function rig() {
  const time = new TestTime();
  const dialogs = new FakeDialogs();
  const log = new MemoryLog();
  const service = new FakeService();
  const coordinator = new OwnerConfirmCoordinator({ clock: time, timers: time, dialogs, log });
  return { time, dialogs, log, service, coordinator };
}

test('三种级别的对话框：标题和正文原样；high 起带“我明白”；只有 highest 默认按“取消”', () => {
  const normal = confirmSpecFor(req({ level: 'normal' }));
  const high = confirmSpecFor(req({ level: 'high' }));
  const highest = confirmSpecFor(req({ level: 'highest' }));
  assert.deepEqual([normal.title, normal.paragraphs], ['清空全部历史', ['这会删掉全部执行记录。', '路径 data/x']]);
  assert.deepEqual([normal.acknowledgeLabel, high.acknowledgeLabel, highest.acknowledgeLabel], [undefined, '我明白', '我明白']);
  assert.deepEqual([normal.defaultButton, high.defaultButton, highest.defaultButton], ['confirm', 'confirm', 'cancel']);
});

test('点确认：回 confirmed，只回一次，不再有定时器', async () => {
  const r = rig();
  r.coordinator.handle(req(), r.service);
  assert.equal(r.dialogs.confirms.length, 1);
  r.dialogs.confirms[0]?.answer({ button: 'confirm', acknowledged: false });
  await flush();
  assert.deepEqual(r.service.sent, [{ type: 'owner_confirm_result', id: 'c1', decision: 'confirmed' }]);
  assert.equal(r.time.pending, 0);
  assert.equal(r.coordinator.busy, false);
});

test('点取消：回 declined', async () => {
  const r = rig();
  r.coordinator.handle(req(), r.service);
  r.dialogs.confirms[0]?.answer({ button: 'cancel', acknowledged: true });
  await flush();
  assert.deepEqual(r.service.sent, [{ type: 'owner_confirm_result', id: 'c1', decision: 'declined' }]);
});

test('high 以上点了确认但没勾“我明白”：按拒绝；勾了才算确认', async () => {
  for (const level of ['high', 'highest'] as const) {
    const r = rig();
    r.coordinator.handle(req({ level }), r.service);
    r.dialogs.confirms[0]?.answer({ button: 'confirm', acknowledged: false });
    await flush();
    assert.equal(r.service.sent[0]?.type === 'owner_confirm_result' && r.service.sent[0].decision, 'declined', level);
    const again = rig();
    again.coordinator.handle(req({ level }), again.service);
    again.dialogs.confirms[0]?.answer({ button: 'confirm', acknowledged: true });
    await flush();
    assert.equal(again.service.sent[0]?.type === 'owner_confirm_result' && again.service.sent[0].decision, 'confirmed', level);
  }
});

test('到期（expiresAt）：关掉对话框，回 expired；之后你再点也不会再回', async () => {
  const r = rig();
  r.coordinator.handle(req(), r.service);
  r.time.advance(299_999);
  assert.deepEqual(r.service.sent, []);
  r.time.advance(1);
  await flush();
  assert.deepEqual(r.service.sent, [{ type: 'owner_confirm_result', id: 'c1', decision: 'expired' }]);
  assert.equal(r.dialogs.confirms[0]?.signal.aborted, true);
  r.dialogs.confirms[0]?.answer({ button: 'confirm', acknowledged: true });
  await flush();
  assert.equal(r.service.sent.length, 1);
});

test('到达时就已过期：不弹对话框，直接回 expired', () => {
  const r = rig();
  r.coordinator.handle(req({ expiresAt: 1_790_000_000_000 }), r.service);
  assert.equal(r.dialogs.confirms.length, 0);
  assert.deepEqual(r.service.sent, [{ type: 'owner_confirm_result', id: 'c1', decision: 'expired' }]);
});

test('已经有一个在等：第二个回 busy（不是 declined：内核会把 declined 记成用户拒绝过），不弹第二个对话框，第一个照常（Z-378）', async () => {
  const r = rig();
  r.coordinator.handle(req(), r.service);
  r.coordinator.handle(req({ id: 'c2' }), r.service);
  assert.equal(r.dialogs.confirms.length, 1);
  assert.deepEqual(r.service.sent, [{ type: 'owner_confirm_result', id: 'c2', decision: 'busy' }]);
  r.dialogs.confirms[0]?.answer({ button: 'confirm', acknowledged: false });
  await flush();
  assert.deepEqual(r.service.sent[1], { type: 'owner_confirm_result', id: 'c1', decision: 'confirmed' });
});

test('对话框出错：按拒绝处理', async () => {
  const r = rig();
  r.coordinator.handle(req(), r.service);
  r.dialogs.confirms[0]?.fail();
  await flush();
  assert.deepEqual(r.service.sent, [{ type: 'owner_confirm_result', id: 'c1', decision: 'declined' }]);
});

test('本机服务没了（abortAll）：关掉对话框，不回复，定时器清掉，可以接新的', async () => {
  const r = rig();
  r.coordinator.handle(req(), r.service);
  r.coordinator.abortAll();
  await flush();
  assert.equal(r.dialogs.confirms[0]?.signal.aborted, true);
  assert.deepEqual(r.service.sent, []);
  assert.equal(r.time.pending, 0);
  r.coordinator.handle(req({ id: 'c3' }), r.service);
  assert.equal(r.dialogs.confirms.length, 2);
});

test('日志只记 id、级别和结果，不记标题和正文', async () => {
  const r = rig();
  r.coordinator.handle(req({ title: '独一无二的标题XYZ', body: ['独一无二的正文QRS'] }), r.service);
  r.dialogs.confirms[0]?.answer({ button: 'cancel', acknowledged: false });
  await flush();
  assert.match(r.log.text, /c1/);
  assert.doesNotMatch(r.log.text, /XYZ|QRS/);
});
