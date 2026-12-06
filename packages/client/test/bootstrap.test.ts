import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Snapshot, StreamFrame } from '@product/protocol';
import type { BootstrapStream, ConnectionState } from '../src/index.js';
import { fail, ok, type Reply } from './support/fake-local-api.js';
import { signIn, withClient, type Harness } from './support/harness.js';

function hello(headSeq: number): StreamFrame {
  return {
    kind: 'hello', protocol: 1, serverTime: 1000, headSeq, projectionVersion: 'p1', transport: 'loopback', session: { scope: 'desktop' },
    components: { components: [], assembly: { source: 'data_dir', revision: 1, drift: false } }, clock: { kind: 'live' }, warnings: [],
  };
}

const snapshotAt = (atSeq: number): Snapshot => ({ atSeq, projectionVersion: 'p1', state: { atSeq } });

/** service.info Just give it to me.sse (auto No need to wait for the retreat!replies Back in a row.*/
function serve({ api }: Harness, replies: readonly (() => Reply)[]): void {
  api.on('service.info', () => ok({ version: '0.1.0', apiVersion: 1, mode: 'desktop', startedAt: 1, projectionVersion: 'p1', catalogVersion: 'c1', headSeq: 0, transports: ['sse'] }));
  let call = 0;
  api.on('snapshot.get', () => {
    const reply = replies[Math.min(call, replies.length - 1)];
    call += 1;
    if (reply === undefined) throw new Error('至少给一种快照回应');
    return reply();
  });
}

function until(stream: BootstrapStream, wanted: (state: ConnectionState) => boolean): Promise<ConnectionState> {
  return new Promise((resolve) => {
    if (wanted(stream.state())) resolve(stream.state());
    const off = stream.onState((state) => {
      if (!wanted(state)) return;
      off();
      resolve(state);
    });
  });
}

test('[E-12] bootstrap：先取快照，再从它的 atSeq 开流（01 第 8.1 节）', async () => {
  await withClient(async (harness) => {
    await signIn(harness);
    serve(harness, [() => ok(snapshotAt(41))]);
    const opened = harness.api.nextStream();
    const { snapshot, stream } = await harness.client.bootstrap();
    assert.deepEqual(snapshot, snapshotAt(41));
    const server = await opened;
    assert.equal(server.request.query.get('after'), '41');
    const live = until(stream, (state) => state.kind === 'live');
    server.send(hello(41), { kind: 'caught_up', seq: 41 });
    await live;
    stream.close();
  });
});

test('[E-12] 收到 resync：先把 resync 帧交给界面、状态 resyncing；重取快照，onSnapshot 交出新快照，再从新的 atSeq 开流', async () => {
  await withClient(async (harness) => {
    await signIn(harness);
    serve(harness, [() => ok(snapshotAt(10)), () => ok(snapshotAt(20))]);
    const first = harness.api.nextStream();
    const { stream } = await harness.client.bootstrap();
    const frames: StreamFrame[] = [];
    const snapshots: Snapshot[] = [];
    stream.onFrame((frame) => frames.push(frame));
    stream.onSnapshot((snapshot) => snapshots.push(snapshot));
    const resyncing = until(stream, (state) => state.kind === 'resyncing');
    const firstServer = await first;
    const second = harness.api.nextStream();
    firstServer.send(hello(10), { kind: 'resync', reason: 'projection_changed' });
    assert.deepEqual(await resyncing, { kind: 'resyncing', reason: 'projection_changed' });
    const server = await second;
    assert.deepEqual([frames.map((frame) => frame.kind), snapshots], [['hello', 'resync'], [snapshotAt(20)]]);
    assert.equal(server.request.query.get('after'), '20');
    const live = until(stream, (state) => state.kind === 'live');
    server.send(hello(20), { kind: 'caught_up', seq: 20 });
    await live;
    stream.close();
  });
});

test('[E-12] 409 cursor_ahead 同样重新引导；重取快照失败按退避再试，401 就停在 unauthorized', async () => {
  await withClient(async (harness) => {
    await signIn(harness);
    const { api, clock } = harness;
    serve(harness, [() => ok(snapshotAt(5)), () => fail(503, 'service_unavailable'), () => ok(snapshotAt(7)), () => fail(401, 'unauthenticated', { reason: 'expired' })]);
    let opens = 0;
    api.on('stream.open', () => ((opens += 1) === 1 ? fail(409, 'cursor_ahead') : { stream: true }));
    const { stream } = await harness.client.bootstrap();
    const snapshots: Snapshot[] = [];
    stream.onSnapshot((snapshot) => snapshots.push(snapshot));
    await api.next('snapshot.get');
    await clock.timer(0);
    const reopened = api.nextStream();
    clock.advance(0);
    const server = await reopened;
    assert.deepEqual([snapshots, server.request.query.get('after')], [[snapshotAt(7)], '7']);
    const stopped = until(stream, (state) => state.kind === 'unauthorized');
    server.send(hello(7), { kind: 'resync', reason: 'too_far_behind' });
    assert.deepEqual(await stopped, { kind: 'unauthorized', reason: 'expired' });
    assert.deepEqual(clock.pending(), []);
    stream.close();
  });
});

test('[E-12] bootstrap 的流也有 wake()：交给里面那条推送流，过期就从同一个序号立刻重连', async () => {
  await withClient(async (harness) => {
    await signIn(harness);
    serve(harness, [() => ok(snapshotAt(41))]);
    const opened = harness.api.nextStream();
    const { stream } = await harness.client.bootstrap();
    const server = await opened;
    const live = until(stream, (state) => state.kind === 'live');
    server.send(hello(41), { kind: 'caught_up', seq: 41 });
    await live;
    harness.clock.suspend(3000);
    const reopened = harness.api.nextStream();
    stream.wake();
    assert.equal(stream.state().kind, 'disconnected');
    assert.equal((await reopened).request.query.get('after'), '41');
    stream.close();
  });
});

test('[E-12] 重取快照遇到不可重试的 403：停在 rejected，不按退避再试', async () => {
  await withClient(async (harness) => {
    await signIn(harness);
    const { api, clock } = harness;
    serve(harness, [() => ok(snapshotAt(5)), () => fail(403, 'bad_host')]);
    api.on('stream.open', () => fail(409, 'cursor_ahead'));
    const { stream } = await harness.client.bootstrap();
    const stopped = until(stream, (state) => state.kind === 'rejected');
    assert.deepEqual(await stopped, { kind: 'rejected', status: 403, code: 'bad_host', message: '假本机接口回 bad_host' });
    assert.deepEqual(clock.pending(), []);
    stream.close();
  });
});
