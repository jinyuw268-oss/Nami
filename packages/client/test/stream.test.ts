import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventEnvelope, LiveChannel, StreamFrame } from '@product/protocol';
import type { ConnectionState } from '../src/index.js';
import { backoffMs, StreamConnection } from '../src/stream.js';
import { fail } from './support/fake-local-api.js';
import { signIn, withClient, type Harness } from './support/harness.js';

const BROWSER: LiveChannel = { kind: 'browser_view', computerSessionId: 'cps_01ARYZ6S41TSV4RRFFQ69G5FAV' };

function hello(headSeq: number, serverTime = 1000): StreamFrame {
  return {
    kind: 'hello', protocol: 1, serverTime, headSeq, projectionVersion: 'p1', transport: 'loopback', session: { scope: 'desktop' },
    components: { components: [], assembly: { source: 'data_dir', revision: 1, drift: false } }, clock: { kind: 'live' }, warnings: [],
  };
}

function event(seq: number): StreamFrame {
  const envelope: EventEnvelope = {
    seq, id: 'evt_01ARYZ6S41TSV4RRFFQ69G5FAV', ts: 1000 + seq, type: 'task.created', v: 1, provenance: 'observed',
    source: { plugin: 'builtin.orchestrator', version: '0.1.0' }, actor: { kind: 'user' }, scope: {}, data: {}, hash: '0123456789abcdef'.repeat(4),
  };
  return { kind: 'event', event: envelope };
}

/** (b) A push stream directly attached to the false machine interface; stream.live The long run.ApiClient The orders are issued.*/
function open(harness: Harness, after: number, transport: 'sse' | 'poll' = 'sse'): { stream: StreamConnection; states: ConnectionState[]; frames: StreamFrame[] } {
  const { api, clock, credentials, client } = harness;
  const http = { baseUrl: api.url, fetch: (url: string, init: RequestInit) => fetch(url, init), clock, credentials };
  const setLive = async (streamId: `stm_${string}`, channels: LiveChannel[]): Promise<void> => void (await client.command('stream.live', { streamId, channels }));
  const stream = new StreamConnection({ http, random: undefined, setLive }, after, transport);
  const states: ConnectionState[] = [stream.state()];
  const frames: StreamFrame[] = [];
  stream.onState((state) => states.push(state));
  stream.onFrame((frame) => frames.push(frame));
  return { stream, states, frames };
}

function until(stream: StreamConnection, wanted: ConnectionState['kind'] | ((state: ConnectionState) => boolean)): Promise<ConnectionState> {
  const matches = typeof wanted === 'string' ? (state: ConnectionState) => state.kind === wanted : wanted;
  return new Promise((resolve) => {
    if (matches(stream.state())) resolve(stream.state());
    const off = stream.onState((state) => {
      if (!matches(state)) return;
      off();
      resolve(state);
    });
  });
}

test('[E-12] 推送流：connecting → catching_up（from 是开流的序号）→ live；帧按到达顺序交出', async () => {
  await withClient(async (harness) => {
    await signIn(harness);
    const opened = harness.api.nextStream();
    const { stream, states, frames } = open(harness, 5);
    const live = until(stream, 'live');
    (await opened).send(hello(7), event(6), event(7), { kind: 'caught_up', seq: 7 });
    await live;
    assert.deepEqual(states.map((state) => state.kind), ['connecting', 'catching_up', 'live']);
    assert.deepEqual(states[1], { kind: 'catching_up', from: 5 });
    assert.deepEqual(frames.map((frame) => frame.kind), ['hello', 'event', 'event', 'caught_up']);
    stream.close();
  });
});

test('[E-12] 01 第 8.2 节：重复的事件丢掉；跳号就断开，从最后一个连续的序号重连；hello 之前来了别的帧也算断开', async () => {
  await withClient(async (harness) => {
    await signIn(harness);
    const { api, clock } = harness;
    const first = api.nextStream();
    const { stream, frames } = open(harness, 5);
    const dropped = until(stream, 'disconnected');
    (await first).send(hello(9), event(6), event(6), event(8));
    assert.deepEqual(await dropped, { kind: 'disconnected', since: clock.now(), lastFrameAt: 1006, attempt: 1 });
    assert.deepEqual(frames.map((frame) => (frame.kind === 'event' ? frame.event.seq : frame.kind)), ['hello', 6]);
    const second = api.nextStream();
    clock.advance(0);
    const again = await second;
    assert.equal(again.request.query.get('after'), '6');
    const secondDrop = until(stream, (state) => state.kind === 'disconnected' && state.attempt === 2);
    again.send(event(7));
    await secondDrop;
    await again.closed;
    assert.equal(frames.length, 2, 'hello 之前来的事件帧不交出');
    stream.close();
  });
});

test('[E-12] 3 秒没收到字节判定断开（08 第 8.4 节第 2 条），带 lastFrameAt 与 attempt；之后按 0、250 毫秒……退避，caught_up 把它清零', async () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 20].map((attempt) => backoffMs(attempt, undefined)), [0, 250, 500, 1000, 2000, 4000, 5000, 5000]);
  assert.deepEqual([backoffMs(2, { next: () => 0 }), backoffMs(2, { next: () => 0.999999 }), backoffMs(1, { next: () => 0 })], [200, 300, 0]);
  await withClient(async (harness) => {
    await signIn(harness);
    const { api, clock } = harness;
    const first = api.nextStream();
    const { stream } = open(harness, 0);
    const live = until(stream, 'live');
    (await first).send(hello(0, 4242), { kind: 'caught_up', seq: 0 });
    await live;
    clock.advance(2999);
    assert.equal(stream.state().kind, 'live');
    const dropped = until(stream, 'disconnected');
    clock.advance(1);
    assert.deepEqual(await dropped, { kind: 'disconnected', since: clock.now(), lastFrameAt: 4242, attempt: 1 });
    const second = api.nextStream();
    clock.advance(0);
    await second;
    clock.advance(3000);
    assert.deepEqual(stream.state(), { kind: 'disconnected', since: clock.now() - 3000, lastFrameAt: 4242, attempt: 2 });
    await clock.timer(250);
    const third = api.nextStream();
    clock.advance(250);
    const relive = until(stream, 'live');
    (await third).send(hello(0, 9000), { kind: 'caught_up', seq: 0 });
    await relive;
    const droppedAgain = until(stream, 'disconnected');
    clock.advance(3000);
    assert.deepEqual(await droppedAgain, { kind: 'disconnected', since: clock.now(), lastFrameAt: 9000, attempt: 1 });
    stream.close();
  });
});

test('[E-12] 401 停止重连，状态 unauthorized 带原因；429 按 Retry-After 再连', async () => {
  await withClient(async (harness) => {
    const { api, clock } = harness;
    const { stream } = open(harness, 0);
    assert.deepEqual(await until(stream, 'unauthorized'), { kind: 'unauthorized', reason: 'missing' });
    assert.deepEqual(clock.pending(), []);
    await signIn(harness);
    api.on('stream.open', () => fail(429, 'too_many_streams', undefined, { 'Retry-After': '2' }));
    const limited = open(harness, 0).stream;
    await until(limited, 'disconnected');
    await clock.timer(2000);
    limited.close();
  });
});

test('[E-12] 409 cursor_ahead 与 resync 帧：状态 resyncing，resync 帧照样交出，不再重连（由 bootstrap 重取快照）', async () => {
  await withClient(async (harness) => {
    await signIn(harness);
    const { api, clock } = harness;
    api.on('stream.open', () => fail(409, 'cursor_ahead'));
    assert.deepEqual(await until(open(harness, 99).stream, 'resyncing'), { kind: 'resyncing', reason: 'cursor_ahead' });
    api.on('stream.open', () => ({ stream: true }));
    const opened = api.nextStream();
    const { stream, frames } = open(harness, 0);
    const resyncing = until(stream, 'resyncing');
    const server = await opened;
    server.send(hello(0), { kind: 'resync', reason: 'too_far_behind' });
    assert.deepEqual(await resyncing, { kind: 'resyncing', reason: 'too_far_behind' });
    assert.deepEqual(frames.at(-1), { kind: 'resync', reason: 'too_far_behind' });
    await server.closed;
    assert.deepEqual(clock.pending(), []);
  });
});

test('[E-12] close() 之后不再有回调，连接关掉；subscribeLive 在 sse 连上后发 stream.live，重连时带 live=', async () => {
  await withClient(async (harness) => {
    await signIn(harness);
    const { api, clock } = harness;
    const first = api.nextStream();
    const { stream, frames } = open(harness, 0);
    const server = await first;
    const live = until(stream, 'live');
    server.send(hello(0), { kind: 'caught_up', seq: 0 });
    await live;
    const asked = api.next('stream.live');
    await stream.subscribeLive([BROWSER]);
    const request = await asked;
    assert.deepEqual([request.path, request.body], [`/api/v1/streams/${server.streamId}/live`, JSON.stringify({ channels: [BROWSER] })]);
    const second = api.nextStream();
    clock.advance(3000);
    clock.advance(0);
    const again = await second;
    assert.deepEqual(again.request.query.getAll('live'), [`browser_view:${BROWSER.computerSessionId}`]);
    const seen = frames.length;
    stream.close();
    again.send(hello(0));
    await again.closed;
    assert.equal(frames.length, seen);
    assert.deepEqual(clock.pending(), []);
  });
});

test('[E-12] wake()（08 第 8.4 节第 4 条，回到前台立即检查）：3 秒没收到字节就当断开、立刻重连；退避中也立刻重连；字节新鲜或已停下就不动', async () => {
  await withClient(async (harness) => {
    await signIn(harness);
    const { api, clock } = harness;
    const first = api.nextStream();
    const { stream } = open(harness, 0);
    const server = await first;
    const live = until(stream, 'live');
    server.send(hello(0, 4242), { kind: 'caught_up', seq: 0 });
    await live;
    clock.suspend(2999);
    stream.wake();
    assert.equal(stream.state().kind, 'live');
    clock.suspend(1);
    const second = api.nextStream();
    stream.wake();
    assert.deepEqual(stream.state(), { kind: 'disconnected', since: clock.now(), lastFrameAt: 4242, attempt: 1 });
    await server.closed;
    const again = await second;
    assert.deepEqual(clock.pending(), [3000]);
    clock.advance(3000);
    assert.deepEqual(clock.pending(), [250]);
    const third = api.nextStream();
    stream.wake();
    assert.deepEqual(clock.pending(), [3000]);
    await again.closed;
    const resyncing = until(stream, 'resyncing');
    (await third).send(hello(0), { kind: 'resync', reason: 'too_far_behind' });
    await resyncing;
    stream.wake();
    assert.deepEqual([stream.state(), clock.pending()], [{ kind: 'resyncing', reason: 'too_far_behind' }, []]);
    stream.close();
  });
});

test('[E-12] 08 的 D-17（Z-325）：不可重试的 403 进 rejected，带码和说明；不再重连，wake() 什么也不做', async () => {
  await withClient(async (harness) => {
    await signIn(harness);
    const { api, clock } = harness;
    let opens = 0;
    api.on('stream.open', () => {
      opens += 1;
      return fail(403, 'bad_origin');
    });
    const { stream } = open(harness, 0);
    assert.deepEqual(await until(stream, 'rejected'), { kind: 'rejected', status: 403, code: 'bad_origin', message: '假本机接口回 bad_origin' });
    assert.deepEqual(clock.pending(), []);
    stream.wake();
    assert.deepEqual([stream.state().kind, clock.pending(), opens], ['rejected', [], 1]);
    stream.close();
  });
});

test('[E-12] phone_images_disabled：带 live 的流丢掉频道、不带 live 立刻重连一次，不退避也不改状态；再被拒才进 rejected', async () => {
  await withClient(async (harness) => {
    await signIn(harness);
    const { api, clock } = harness;
    const lives: string[][] = [];
    let refuseAll = false;
    api.on('stream.open', (request) => {
      const live = request.query.getAll('live');
      lives.push(live);
      return live.length > 0 || refuseAll ? fail(403, 'phone_images_disabled') : { stream: true };
    });
    const first = api.nextStream();
    const { stream, states } = open(harness, 0);
    const server = await first;
    const live = until(stream, 'live');
    server.send(hello(0), { kind: 'caught_up', seq: 0 });
    await live;
    await stream.subscribeLive([BROWSER]);
    const second = api.nextStream();
    clock.advance(3000);
    clock.advance(0);
    const again = await second;
    const channel = `browser_view:${BROWSER.computerSessionId}`;
    assert.deepEqual(lives, [[], [channel], []]);
    assert.deepEqual(states.slice(-1), [{ kind: 'disconnected', since: clock.now(), lastFrameAt: 1000, attempt: 1 }]);
    const caughtUp = until(stream, 'live');
    again.send(hello(0), { kind: 'caught_up', seq: 0 });
    await caughtUp;
    refuseAll = true;
    await stream.subscribeLive([BROWSER]);
    const rejected = until(stream, 'rejected');
    clock.advance(3000);
    clock.advance(0);
    assert.deepEqual(await rejected, { kind: 'rejected', status: 403, code: 'phone_images_disabled', message: '假本机接口回 phone_images_disabled' });
    assert.deepEqual([lives.slice(3), clock.pending()], [[[channel], []], []]);
    stream.close();
  });
});
