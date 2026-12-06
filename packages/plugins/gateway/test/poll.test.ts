// Long-term round of inquiry (08 Section 8.5): no beginning of interpretation of false host measurements, semantics of frame SSE: First time to hello♪ And the flow marks, after re-send ♪caught_up Wait when there's no incident.wait Here.heartbeat.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Principal } from '@product/contracts';
import { parseJson, pollResponse, type PollResponse } from '@product/protocol';
import { FakeClock, SeededIds } from '@product/testkit';
import { PollHub, type ApiResponse } from '../src/index.js';
import { FakeHost } from './fake-host.js';
import { LOOPBACK } from './support.js';

const DESKTOP: Principal = { kind: 'desktop', sessionId: 'ssn_01ARYZ6S41TSV4RRFFQ69G5FAV', holder: 'window' };
const DEVICE: Principal = { kind: 'device', deviceId: 'dev_01ARYZ6S41TSV4RRFFQ69G5FAV', scope: 'device' };

async function harness(events: number): Promise<{ clock: FakeClock; host: FakeHost; hub: PollHub }> {
  const clock = new FakeClock();
  const host = new FakeHost(clock);
  await host.append(events);
  const hub = new PollHub({ clock, host, ids: new SeededIds({ seed: 9, clock }), projectionVersion: 'p1', warnings: () => [] });
  return { clock, host, hub };
}

function ask(query: string, streamId?: string, principal: Principal = DESKTOP): Parameters<PollHub['poll']>[0] {
  const base = { principal, conn: LOOPBACK, query: new URLSearchParams(query) };
  return streamId === undefined ? base : { ...base, streamId };
}

function body(response: ApiResponse): PollResponse {
  assert.equal(response.status, 200, response.text ?? JSON.stringify(response.body));
  const parsed = parseJson(response.text ?? '', pollResponse);
  if (!parsed.ok) throw new Error('长轮询的回应体不合格');
  return parsed.value;
}

const kinds = (page: PollResponse): string[] => page.frames.map((frame) => (frame.kind === 'event' ? `event:${frame.event.seq}` : frame.kind));

test('[E-12] 第一次长轮询：hello、补发到末尾、caught_up，cursor 是最后一个事件的序号，响应头给 X-Stream-Id；不等 wait', async () => {
  const { hub } = await harness(2);
  const first = await hub.poll(ask('after=0'));
  assert.deepEqual([kinds(body(first)), body(first).cursor], [['hello', 'event:1', 'event:2', 'caught_up'], 2]);
  assert.match(first.headers['X-Stream-Id'] ?? '', /^stm_/);
  const fresh = await hub.poll(ask('after=2'));
  assert.deepEqual(kinds(body(fresh)), ['hello', 'caught_up'], '起点就是末尾：hello 后直接 caught_up');
});

test('[E-12] 带着流标识再来：没有事件最多等 wait 毫秒，回一个 heartbeat，cursor 是请求的起点；等的时候来了事件就立刻回', async () => {
  const { clock, host, hub } = await harness(1);
  const first = await hub.poll(ask('after=0'));
  const streamId = first.headers['X-Stream-Id'];
  const idle = hub.poll(ask('after=1&wait=1500', streamId));
  await clock.advance(1499);
  let settled = false;
  // void: Just to see if it's back, and it's the same down there.await.
  void idle.then(() => {
    settled = true;
  });
  await clock.advance(0);
  assert.equal(settled, false, '1499 毫秒时还在等');
  await clock.advance(1);
  const beat = await idle;
  assert.deepEqual([kinds(body(beat)), body(beat).cursor, beat.headers['X-Stream-Id']], [['heartbeat'], 1, undefined]);
  const waiting = hub.poll(ask('after=1', streamId));
  await host.append(1);
  await clock.advance(0);
  assert.deepEqual([kinds(body(await waiting)), body(await waiting).cursor], [['event:2'], 2]);
});

test('[E-12] 长轮询的校验：wait 超过 1500 或不是整数 422；游标超过末尾 409 cursor_ahead；别人的流标识当新流重给 hello', async () => {
  const { hub } = await harness(1);
  for (const query of ['after=0&wait=1501', 'after=0&wait=1.5', 'after=-1']) assert.equal((await hub.poll(ask(query))).status, 422, query);
  const ahead = await hub.poll(ask('after=9'));
  assert.equal(ahead.status, 409);
  const mine = (await hub.poll(ask('after=0'))).headers['X-Stream-Id'];
  const stolen = await hub.poll(ask('after=1', mine, DEVICE));
  assert.equal(kinds(body(stolen))[0], 'hello');
  assert.notEqual(stolen.headers['X-Stream-Id'], mine);
});

test('[E-12] 服务停止：等着的立刻回 heartbeat，之后的请求 503', async () => {
  const { hub } = await harness(0);
  const streamId = (await hub.poll(ask('after=0'))).headers['X-Stream-Id'];
  const waiting = hub.poll(ask('after=0', streamId));
  await Promise.resolve();
  hub.stopAll();
  assert.deepEqual(kinds(body(await waiting)), ['heartbeat']);
  assert.equal((await hub.poll(ask('after=0', streamId))).status, 503);
});
