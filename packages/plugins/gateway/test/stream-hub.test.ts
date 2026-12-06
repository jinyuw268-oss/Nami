// The tracks before the opening of the flow (08 Section 8.1, 8.3 Section 6-8 Steps, 5.3): no beginnings for the false host.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Principal } from '@product/contracts';
import { SeededIds } from '@product/testkit';
import { StreamHub, type ApiResponse, type OpenedStream, type StreamRequest } from '../src/index.js';
import { FakeHost } from './fake-host.js';
import { MemoryWriter } from './stream-support.js';
import { authHarness, LOOPBACK, type AuthHarness } from './support.js';

interface Harness extends AuthHarness { host: FakeHost; hub: StreamHub; principal: Principal }

async function harness(events: number): Promise<Harness> {
  const base = authHarness();
  const host = new FakeHost(base.clock);
  await host.append(events);
  const hub = new StreamHub({ clock: base.clock, host, auth: base.auth, ids: new SeededIds({ seed: 5, clock: base.clock }), projectionVersion: 'p1', warnings: () => [] });
  const minted = base.auth.mintLoginCode('window', 60_000);
  const exchanged = base.auth.exchangeLoginCode(minted.code, LOOPBACK);
  if ('fail' in exchanged) throw new Error('登录失败');
  const principal = base.auth.authenticate(exchanged.token, LOOPBACK);
  if ('fail' in principal) throw new Error('凭据无效');
  return { ...base, host, hub, principal };
}

function ask(h: Harness, query: string, lastEventId?: string): StreamRequest {
  const base = { principal: h.principal, conn: LOOPBACK, query: new URLSearchParams(query), recheck: () => true };
  return lastEventId === undefined ? base : { ...base, lastEventId };
}

function opened(result: ApiResponse | OpenedStream): OpenedStream {
  if (!('start' in result)) throw new Error(`没开成：${result.status}`);
  return result;
}

function errorCode(result: ApiResponse | OpenedStream): string {
  if ('start' in result) return 'opened';
  const body = result.body;
  const error = body !== null && typeof body === 'object' && !Array.isArray(body) ? body['error'] : undefined;
  const code = error !== null && typeof error === 'object' && !Array.isArray(error) ? error['code'] : undefined;
  return `${result.status} ${String(code)}`;
}

test('[E-14] 8.1（D-15）：after 与 Last-Event-ID 都可省、取较大；大于末尾 409 cursor_ahead；不合格 422；响应头带 X-Stream-Id', async () => {
  const h = await harness(3);
  const fresh = opened(h.hub.open(ask(h, '')));
  assert.match(fresh.headers['X-Stream-Id'] ?? '', /^stm_/);
  assert.equal(fresh.headers['Content-Type'], 'text/event-stream; charset=utf-8');
  const all = new MemoryWriter();
  void fresh.start(all);   // The flow's open. It's just a frame.
  await h.clock.advance(0);
  assert.deepEqual(all.kinds(), ['hello', 'event:1', 'event:2', 'event:3', 'caught_up:3']);
  const header = new MemoryWriter();
  void opened(h.hub.open(ask(h, 'after=1', '3'))).start(header);   // Ibid.
  await h.clock.advance(0);
  assert.deepEqual(header.kinds(), ['hello', 'caught_up:3']);
  assert.equal(errorCode(h.hub.open(ask(h, 'after=4'))), '409 cursor_ahead');
  assert.equal(errorCode(h.hub.open(ask(h, 'after=-1'))), '422 invalid_body');
  assert.equal(errorCode(h.hub.open(ask(h, '', 'x'))), '422 invalid_body');
});

test('[E-14] 8.3 第 6 步：桌面会话被结束，它的流立即关；名额与会话上的流计数放回', async () => {
  const h = await harness(0);
  const ended = opened(h.hub.open(ask(h, ''))).start(new MemoryWriter());
  if (h.principal.kind !== 'desktop') throw new Error('应是桌面会话');
  h.auth.endSession(h.principal.sessionId, 'logout');
  assert.equal(await ended, 'credentials');
  assert.deepEqual([h.hub.count(), h.host.subscribers(), h.clock.pending()], [0, 0, 0]);
});

test('[E-14] 5.3 条数上限：一个桌面会话同时 3 条，第 4 条 429 too_many_streams 带 Retry-After；没开始写的可以放掉；停止时全关、不接新的', async () => {
  const h = await harness(0);
  const streams = [1, 2, 3].map(() => opened(h.hub.open(ask(h, ''))));
  const refused = h.hub.open(ask(h, ''));
  assert.equal(errorCode(refused), '429 too_many_streams');
  assert.ok(!('start' in refused) && refused.headers['Retry-After'] === '1');
  streams[2]?.cancel();
  const running = opened(h.hub.open(ask(h, ''))).start(new MemoryWriter());
  h.hub.stopAll();
  assert.equal(await running, 'stopping');
  assert.equal(errorCode(h.hub.open(ask(h, ''))), '503 service_unavailable');
  assert.equal(await streams[0]?.start(new MemoryWriter()), 'stopping');
  assert.equal(h.hub.count(), 0);
});
