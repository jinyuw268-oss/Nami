import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PICK_FOLDER_HOLD_MS, type ServiceToShell } from '@product/protocol';
import { FakeClock } from '@product/testkit';
import { Dialogs, type PickOutcome } from '../../src/channel/dialogs.js';

// The time limit for the selection of folders is the same as for the cancellation: the kernel side and the gateway is the same time limit, and the number of the registered serial number is cancelled and removed by point.
function rig(): { dialogs: Dialogs; clock: FakeClock; sent: ServiceToShell[] } {
  const clock = new FakeClock();
  const sent: ServiceToShell[] = [];
  const dialogs = new Dialogs({ mode: 'desktop', clock, send: (message) => sent.push(message), notice: () => undefined, hasTerminal: true });
  return { dialogs, clock, sent };
}

function track<T>(promise: Promise<T>): { value: () => T | undefined } {
  let result: T | undefined;
  // void: result in result Read by the test; these promise No, no, no. It's a flaw. Make it an unprocessed rejection.
  void promise.then((value) => {
    result = value;
  });
  return { value: () => result };
}

const picks = (sent: ServiceToShell[]): { id: number }[] => sent.flatMap((message) => (message.type === 'pick_folder' ? [{ id: message.id }] : []));

test('[Z-464] 时限和网关一样：5 分钟', () => {
  assert.equal(PICK_FOLDER_HOLD_MS, 300_000);
});

test('[Z-464] 到点按取消返回、清掉计时和序号；差 1 毫秒不算；之后外壳迟到的 folder_picked 不再认', async () => {
  const { dialogs, clock, sent } = rig();
  const outcome = track(dialogs.pickFolder('workspace', false));
  await clock.advance(PICK_FOLDER_HOLD_MS - 1);
  assert.equal(outcome.value(), undefined);
  await clock.advance(1);
  assert.deepEqual(outcome.value(), { kind: 'cancelled' } satisfies PickOutcome);
  assert.equal(clock.pending(), 0);
  const [{ id }] = picks(sent) as [{ id: number }];
  assert.equal(dialogs.onFolderPicked({ type: 'folder_picked', id, paths: ['late'] }), false);
  assert.equal(dialogs.isLatePick(id), true, '这个序号发出过：是迟到的，不是编造的');
  assert.equal(dialogs.isLatePick(id + 50), false);
  assert.equal(dialogs.isLatePick(0), false);
});

test('[Z-464] 时限可以由调用方给；到点以后还能再选一次（序号换新的）', async () => {
  const { dialogs, clock, sent } = rig();
  const first = track(dialogs.pickFolder('workspace', false, { ttlMs: 1000 }));
  await clock.advance(1000);
  assert.deepEqual(first.value(), { kind: 'cancelled' });
  const second = track(dialogs.pickFolder('workspace', false));
  const ids = picks(sent).map((entry) => entry.id);
  assert.equal(ids.length, 2);
  assert.notEqual(ids[0], ids[1]);
  dialogs.onFolderPicked({ type: 'folder_picked', id: ids[1] ?? -1, paths: ['x'] });
  await Promise.resolve();
  assert.deepEqual(second.value(), { kind: 'picked', paths: ['x'] });
  assert.equal(clock.pending(), 0);
});

test('[Z-464] 取消信号来了：按取消返回、清掉计时和序号；信号在发出之前就已取消：不发 pick_folder', async () => {
  const { dialogs, clock, sent } = rig();
  const controller = new AbortController();
  const outcome = track(dialogs.pickFolder('workspace', false, { signal: controller.signal }));
  controller.abort();
  await Promise.resolve();
  assert.deepEqual(outcome.value(), { kind: 'cancelled' });
  assert.equal(clock.pending(), 0);
  const [{ id }] = picks(sent) as [{ id: number }];
  assert.equal(dialogs.onFolderPicked({ type: 'folder_picked', id, paths: ['late'] }), false);

  const already = AbortSignal.abort();
  assert.deepEqual(await dialogs.pickFolder('workspace', false, { signal: already }), { kind: 'cancelled' });
  assert.equal(picks(sent).length, 1, '没有再发');
});

test('[Z-464] 正常选完以后信号再来：什么也不发生', async () => {
  const { dialogs, clock, sent } = rig();
  const controller = new AbortController();
  const outcome = track(dialogs.pickFolder('workspace', false, { signal: controller.signal }));
  const [{ id }] = picks(sent) as [{ id: number }];
  dialogs.onFolderPicked({ type: 'folder_picked', id, paths: ['ok'] });
  await Promise.resolve();
  controller.abort();
  await Promise.resolve();
  assert.deepEqual(outcome.value(), { kind: 'picked', paths: ['ok'] });
  assert.equal(clock.pending(), 0);
});

test('[Z-464] 同一时间只挂一个选择框（外壳也是这样）：第二个立刻按取消返回，不发第二条；第一个不受影响', async () => {
  const { dialogs, sent } = rig();
  const first = track(dialogs.pickFolder('workspace', false));
  assert.deepEqual(await dialogs.pickFolder('workspace', false), { kind: 'cancelled' });
  assert.equal(picks(sent).length, 1);
  const [{ id }] = picks(sent) as [{ id: number }];
  dialogs.onFolderPicked({ type: 'folder_picked', id, paths: ['a'] });
  await Promise.resolve();
  assert.deepEqual(first.value(), { kind: 'picked', paths: ['a'] });
});

test('[Z-464] 输入关闭：等着的按 unavailable 结束，计时一并清掉', async () => {
  const { dialogs, clock } = rig();
  const waiting = track(dialogs.pickFolder('workspace', false));
  dialogs.inputClosed();
  await Promise.resolve();
  assert.deepEqual(waiting.value(), { kind: 'unavailable' });
  assert.equal(clock.pending(), 0);
});
