import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '@product/client';
import { toyEvent, toyProjection, toyStateAt } from './support/toyWorld.js';
import { flush, harness, helloFrame, started } from './support/storeHarness.js';
// 07 Section 2.3, 3.1, 3.2, 3.5: Main line of the state container - snapshot, push, school, connecting state, handling of errors, idle.

test('[E-01] 起点：还没有快照，世界是玩具模型的初始状态，连接是“连接中”，本地状态是默认值；什么都不排', () => {
  const { store, env, clock } = harness();
  const snap = store.getSnapshot();
  assert.equal(snap.ready, false);
  assert.deepEqual(snap.world, toyProjection.initial());
  assert.equal(snap.headSeq, 0);
  assert.equal(snap.hello, null);
  assert.deepEqual(snap.connection, { kind: 'connecting' });
  assert.equal(snap.fault, null);
  assert.equal(snap.local.view, 'chat');
  assert.equal(snap.now, clock.now());
  assert.deepEqual(snap.mode, { kind: 'live', speed: 1 });
  assert.equal(env.pendingFrames, 0);
  assert.equal(env.pendingTimers, 0);
});

test('[E-01] start 取一次快照；重复 start 不重复取', () => {
  const { store, client } = harness();
  store.start();
  store.start();
  assert.equal(client.bootstrapCalls, 1);
});

test('[E-01] 快照到了：世界取自快照；通知只在画面时钟的一帧里发，一次', async () => {
  const h = harness();
  h.store.start();
  h.client.resolveBootstrap({ atSeq: 2, projectionVersion: toyProjection.projectionVersion, state: toyStateAt(2) });
  await flush();
  assert.equal(h.notifications(), 0, '帧之前不通知');
  assert.equal(h.store.getSnapshot().ready, false, '帧之前快照对象不变');
  assert.equal(h.env.runFrame(), 1);
  assert.equal(h.notifications(), 1);
  const snap = h.store.getSnapshot();
  assert.equal(snap.ready, true);
  assert.equal(snap.headSeq, 2);
  assert.equal(snap.world.events, 2);
});

test('[E-01] 一帧里来多条事件：各自推算，通知一次；快照对象换新', async () => {
  const h = await started();
  const before = h.store.getSnapshot();
  const base = h.notifications();
  h.stream.emit({ kind: 'event', event: toyEvent(3) });
  h.stream.emit({ kind: 'event', event: toyEvent(4) });
  h.stream.emit({ kind: 'event', event: toyEvent(5) });
  assert.equal(h.store.getSnapshot(), before, '帧之前不变');
  assert.equal(h.env.pendingFrames, 1);
  h.env.runFrame();
  assert.equal(h.notifications() - base, 1);
  const after = h.store.getSnapshot();
  assert.notEqual(after, before);
  assert.equal(after.world.events, 5);
  assert.equal(after.headSeq, 5);
  assert.equal(Object.isFrozen(before.world) || before.world === after.world, false, '旧快照里的世界不被改');
  assert.equal(before.world.events, 2);
});

test('[E-02] hello 存下来，并用它的服务器时间校时；heartbeat 也校', async () => {
  const h = await started();
  h.stream.emit(helloFrame(1_006_000));
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().hello?.kind, 'hello');
  assert.equal(h.store.getSnapshot().serverOffsetMs, 6_000);
  assert.equal(h.store.getSnapshot().now, 1_006_000);
  h.env.advance(1_000);
  h.stream.emit({ kind: 'heartbeat', serverTime: 1_007_400, headSeq: 2 });
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().serverOffsetMs, 6_400, '比旧值大 250 毫秒以上才改');
});

test('[E-02] 连接状态跟着流走；断开时服务器时间停住（不倒退），重新连上追到当前估计', async () => {
  const h = await started();
  h.stream.emit(helloFrame(1_000_000));
  h.stream.setState({ kind: 'live' });
  h.env.runFrame();
  assert.deepEqual(h.store.getSnapshot().connection, { kind: 'live' });
  h.env.advance(2_000);
  assert.equal(h.clock.peek(), 1_002_000, '命令的 sentAt 之类已经用过这个值');
  h.stream.setState({ kind: 'disconnected', since: 1_002_000, lastFrameAt: 1_000_000, attempt: 1 });
  h.env.runFrame();
  const frozenAt = h.store.getSnapshot().now;
  assert.equal(frozenAt, 1_002_000, '不倒退优先：停在已经给出去的较大值');
  h.env.advance(10_000);
  h.store.local((s) => ({ ...s, view: 'scene' }));
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().now, frozenAt);
  h.stream.setState({ kind: 'live' });
  h.env.advance(500);
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().now, 1_012_500, '服务器在断开期间照样走，连上后追到当前估计');
});

test('[E-01] 快照的推算版本和界面里的模型不一致：不用它，进 fault，世界不变', async () => {
  const h = harness();
  h.store.start();
  h.client.resolveBootstrap({ atSeq: 9, projectionVersion: 'other@2', state: toyStateAt(9) });
  await flush();
  h.env.runFrame();
  const snap = h.store.getSnapshot();
  assert.equal(snap.fault?.kind, 'projection_mismatch');
  assert.equal(snap.ready, false);
  assert.equal(snap.world.events, 0);
});

test('[E-01] 快照里的 state 校验不过：进 fault，不拿来用', async () => {
  const h = harness();
  h.store.start();
  h.client.resolveBootstrap({ atSeq: 3, projectionVersion: toyProjection.projectionVersion, state: { events: 'many' } });
  await flush();
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().fault?.kind, 'bad_snapshot');
  assert.equal(h.store.getSnapshot().ready, false);
});

test('[E-01] 推算抛错（事件顺序乱了）：进 fault，之后的事件不再应用，世界停在出错前', async () => {
  const h = await started();
  h.stream.emit({ kind: 'event', event: toyEvent(2) });
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().fault?.kind, 'projection_error');
  assert.equal(h.store.getSnapshot().world.events, 2);
  h.stream.emit({ kind: 'event', event: toyEvent(3) });
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().world.events, 2);
});

test('[E-01] 重新同步后新快照到了：整个世界换成新的', async () => {
  const h = await started();
  h.stream.setState({ kind: 'resyncing', reason: 'too_far_behind' });
  h.stream.emitSnapshot({ atSeq: 40, projectionVersion: toyProjection.projectionVersion, state: toyStateAt(40) });
  h.stream.setState({ kind: 'catching_up', from: 40 });
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().headSeq, 40);
  assert.equal(h.store.getSnapshot().world.events, 40);
});

test('[E-01] 临时帧：每个频道只留最新一帧', async () => {
  const h = await started();
  const channel = { kind: 'browser_view' as const, computerSessionId: 'cps_0123456789ABCDEFGHJKMNPQRS' as const };
  const frame = (at: number) => ({ at, mime: 'image/png' as const, width: 1, height: 1, data: 'AA==' });
  h.stream.emit({ kind: 'live', channel, afterSeq: 2, frame: frame(1) });
  h.stream.emit({ kind: 'live', channel, afterSeq: 2, frame: frame(2) });
  h.env.runFrame();
  const live = h.store.getSnapshot().live;
  assert.deepEqual(Object.keys(live), [`browser_view:${channel.computerSessionId}`]);
  assert.equal(Object.values(live)[0]?.at, 2);
});

test('[E-01] stop：流关掉，订阅都撤掉，之后的事件和帧都不再影响快照', async () => {
  const h = await started();
  const before = h.store.getSnapshot();
  h.store.stop();
  assert.equal(h.stream.closed, true);
  h.stream.emit({ kind: 'event', event: toyEvent(3) });
  h.env.runFrame();
  assert.equal(h.store.getSnapshot(), before);
});

test('[E-01] 退订后不再通知', async () => {
  const h = await started();
  let calls = 0;
  const off = h.store.subscribe(() => { calls += 1; });
  h.stream.emit({ kind: 'event', event: toyEvent(3) });
  h.env.runFrame();
  assert.equal(calls, 1);
  off();
  h.stream.emit({ kind: 'event', event: toyEvent(4) });
  h.env.runFrame();
  assert.equal(calls, 1);
});

test('[E-02] 空闲：连上、事件都处理完、没有待办命令之后，不排帧也不留定时器', async () => {
  const h = await started();
  h.stream.setState({ kind: 'live' });
  h.stream.emit({ kind: 'event', event: toyEvent(3) });
  h.env.runFrame();
  assert.equal(h.env.pendingFrames, 0);
  assert.equal(h.env.pendingTimers, 0);
  const before = h.env.requested;
  h.env.advance(60_000);
  assert.deepEqual(h.env.requested, before);
});

test('[E-01] 取快照被不可重试的 403 拒绝：进入 rejected，不排重试；点“重新连接”才重新取', async () => {
  const { store, client, env } = harness();
  store.start();
  client.rejectBootstrap(new ApiError({ code: 'bad_host', status: 403, message: '主机名不在白名单里', retryable: false }));
  await flush();
  env.runFrame();
  assert.deepEqual(store.getSnapshot().connection, { kind: 'rejected', status: 403, code: 'bad_host', message: '主机名不在白名单里' });
  assert.equal(env.pendingTimers, 0);
  assert.equal(client.bootstrapCalls, 1);
  store.reconnect();
  assert.equal(client.bootstrapCalls, 2);
  env.runFrame();
  assert.equal(store.getSnapshot().connection.kind, 'connecting');
});

test('[E-01] 推送流进入 rejected 后：重新连接关掉旧流再取快照；不在 rejected 时 reconnect 什么也不做', async () => {
  const { store, client, stream } = await started();
  store.reconnect();
  assert.equal(client.bootstrapCalls, 1);
  stream.setState({ kind: 'rejected', status: 403, code: 'bad_origin', message: 'x' });
  store.reconnect();
  assert.equal(stream.closed, true);
  assert.equal(client.bootstrapCalls, 2);
});
