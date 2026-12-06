import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '@product/client';
import { toyProjection, toyStateAt } from './support/toyWorld.js';
import { AGENT, fakeFragment, flush, harness, memoryStorage, started } from './support/storeHarness.js';
// 07 Section 2.3,3.1: Refusal to avoid a snapshot, return to the front desk, local status and address footage, localStorage The connection.

test('[E-01] 第一次取快照失败：401 进“未登录”，不重试', async () => {
  const h = harness();
  h.store.start();
  h.client.rejectBootstrap(new ApiError({ code: 'unauthenticated', status: 401, message: 'x', retryable: false, details: { reason: 'expired' } }));
  await flush();
  h.env.runFrame();
  assert.deepEqual(h.store.getSnapshot().connection, { kind: 'unauthorized', reason: 'expired' });
  h.env.advance(60_000);
  assert.equal(h.client.bootstrapCalls, 1);
});

test('[E-01] 第一次取快照失败：连不上就按 0、250、500… 毫秒退避重试，状态是“已断开”', async () => {
  const h = harness();
  const down = () => new ApiError({ code: 'network_error', status: 0, message: 'x', retryable: true });
  h.store.start();
  h.client.rejectBootstrap(down());
  await flush();
  h.env.runFrame();
  const c = h.store.getSnapshot().connection;
  assert.equal(c.kind, 'disconnected');
  assert.equal(c.kind === 'disconnected' ? c.attempt : -1, 1);
  h.env.advance(0);
  assert.equal(h.client.bootstrapCalls, 2, '第一次退避是 0 毫秒');
  h.client.rejectBootstrap(down());
  await flush();
  h.env.advance(249);
  assert.equal(h.client.bootstrapCalls, 2);
  h.env.advance(1);
  assert.equal(h.client.bootstrapCalls, 3, '第二次退避 250 毫秒');
  h.client.resolveBootstrap({ atSeq: 1, projectionVersion: toyProjection.projectionVersion, state: toyStateAt(1) });
  await flush();
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().ready, true);
});

test('[E-01] wake：正在退避就立刻重试；已经连上就交给流去检查', async () => {
  const h = harness();
  h.store.start();
  h.client.rejectBootstrap(new ApiError({ code: 'network_error', status: 0, message: 'x', retryable: true }));
  await flush();
  h.env.advance(0);
  h.client.rejectBootstrap(new ApiError({ code: 'network_error', status: 0, message: 'x', retryable: true }));
  await flush();
  assert.equal(h.client.bootstrapCalls, 2);
  h.store.wake();
  assert.equal(h.client.bootstrapCalls, 3);
  const stream = h.client.resolveBootstrap({ atSeq: 0, projectionVersion: toyProjection.projectionVersion, state: toyStateAt(0) });
  await flush();
  h.store.wake();
  assert.equal(stream.wakeCalls, 1);
});

test('[E-01] 本地状态：改了才排帧；通知也在帧里；没变（同一个引用）什么都不做', async () => {
  const h = await started();
  const base = h.notifications();
  h.store.local((s) => s);
  assert.equal(h.env.pendingFrames, 0);
  h.store.local((s) => ({ ...s, view: 'scene' }));
  assert.equal(h.store.getSnapshot().local.view, 'chat', '帧之前快照不变');
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().local.view, 'scene');
  assert.equal(h.notifications() - base, 1);
});

test('[E-01] 起点的本地状态：地址片段优先，其次 localStorage，最后默认值', () => {
  const storage = memoryStorage({ 'ui.v1.view': '"tasks"', 'ui.v1.dismissed': JSON.stringify({ 'intro:safety': 1 }) });
  const fragment = fakeFragment(`#/scene?agent=${AGENT}&probe=1`);
  const { store } = harness({ storage, fragment });
  const local = store.getSnapshot().local;
  assert.equal(local.view, 'scene');
  assert.equal(local.selection.agentId, AGENT);
  assert.deepEqual(local.dismissed, { 'intro:safety': 1 });
  const { store: store2 } = harness({ storage });
  assert.equal(store2.getSnapshot().local.view, 'tasks');
});

test('[E-01] 视图和选中变了写进地址片段（保留不认识的参数）；别的本地状态变了不写', async () => {
  const fragment = fakeFragment('#/chat?probe=1');
  const h = await started({ fragment });
  h.store.local((s) => ({ ...s, view: 'scene', selection: { agentId: AGENT } }));
  assert.deepEqual(fragment.writes, [`#/scene?agent=${AGENT}&probe=1`]);
  h.store.local((s) => ({ ...s, drawers: { ...s.drawers, inbox: true } }));
  assert.equal(fragment.writes.length, 1);
});

test('[E-01] 地址片段被浏览器的前进后退改了：本地状态跟着变，不再写回去', async () => {
  const fragment = fakeFragment('#/chat');
  const h = await started({ fragment });
  fragment.fire(`#/tasks?agent=${AGENT}`);
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().local.view, 'tasks');
  assert.equal(h.store.getSnapshot().local.selection.agentId, AGENT);
  assert.deepEqual(fragment.writes, []);
});

test('[E-01] 要存的四项变了就写 localStorage', async () => {
  const storage = memoryStorage();
  const h = await started({ storage });
  h.store.local((s) => ({ ...s, dismissed: { 'intro:safety': 1 } }));
  assert.equal(storage.data.get('ui.v1.dismissed'), '{"intro:safety":1}');
  h.store.local((s) => ({ ...s, drafts: { chat: 'x' } }));
  assert.equal(storage.data.has('ui.v1.drafts'), false, '草稿不存');
});

test('[E-01] 依据面板取事件：经 events.list?seqs=，取回的永久缓存', async () => {
  const h = await started();
  h.client.answer = (_name, params) => ({
    events: (params as { seqs: number[] }).seqs.map((seq) => ({ seq })), headSeq: 9,
  });
  assert.deepEqual((await h.store.events([4, 3])).map((e) => e.seq), [3, 4]);
  const eventQueries = (): unknown[] => h.client.queried.filter((q) => q.name === 'events.list');
  assert.deepEqual(eventQueries(), [{ name: 'events.list', params: { seqs: [3, 4] } }]);
  await h.store.events([3]);
  assert.equal(eventQueries().length, 1, '同样的序号不再取');
});
