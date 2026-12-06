import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { LiveChannel, StreamFrame } from '@product/protocol';
import { runPoll, runSse, type Cursor, type TransportEnd, type TransportSink } from '../src/stream-transports.js';
import type { HttpContext } from '../src/http.js';
import { fail, ok } from './support/fake-local-api.js';
import { signIn, withClient, type Harness } from './support/harness.js';

const BROWSER: LiveChannel = { kind: 'browser_view', computerSessionId: 'cps_01ARYZ6S41TSV4RRFFQ69G5FAV' };
const HELLO: StreamFrame = {
  kind: 'hello', protocol: 1, serverTime: 1000, headSeq: 0, projectionVersion: 'p1', transport: 'loopback', session: { scope: 'desktop' },
  components: { components: [], assembly: { source: 'data_dir', revision: 1, drift: false } }, clock: { kind: 'live' }, warnings: [],
};
const CAUGHT_UP: StreamFrame = { kind: 'caught_up', seq: 0 };

interface Recorded extends TransportSink {
  readonly frames: StreamFrame[];
  readonly ids: string[];
  bytes(): void;
  readonly byteCalls: () => number;
  readonly ended: Promise<TransportEnd>;
  framesSoFar(count: number): Promise<void>;
}

/** (a) Record all the transmissions; accept Decision frame () Return value*/
function recorder(accept: (frame: StreamFrame) => boolean = () => true): Recorded {
  const frames: StreamFrame[] = [];
  const ids: string[] = [];
  const waiting: { count: number; resolve: () => void }[] = [];
  let byteCalls = 0;
  let finish: (end: TransportEnd) => void = () => undefined;
  const ended = new Promise<TransportEnd>((resolve) => {
    finish = resolve;
  });
  return {
    frames, ids, ended, byteCalls: () => byteCalls,
    bytes: () => {
      byteCalls += 1;
    },
    frame: (frame) => {
      frames.push(frame);
      for (const entry of waiting.filter((candidate) => frames.length >= candidate.count)) entry.resolve();
      return accept(frame);
    },
    streamId: (id) => {
      ids.push(id);
    },
    end: (end) => finish(end),
    framesSoFar: (count) => (frames.length >= count ? Promise.resolve() : new Promise((resolve) => waiting.push({ count, resolve }))),
  };
}

function http({ api, clock, credentials }: Harness): HttpContext {
  return { baseUrl: api.url, fetch: (url, init) => fetch(url, init), clock, credentials };
}

function cursor(after: number, live: readonly LiveChannel[] = [], streamId?: `stm_${string}`): Cursor {
  return { after: () => after, streamId: () => streamId, live: () => live };
}

test('[E-12] sse：GET /api/v1/stream?after=&live=，带 Authorization；交出 X-Stream-Id 和逐个校验过的帧；服务端关了是 closed', async () => {
  await withClient(async (harness) => {
    await signIn(harness);
    const opened = harness.api.nextStream();
    const sink = recorder();
    runSse(http(harness), cursor(5, [BROWSER]), sink);
    const stream = await opened;
    assert.equal(stream.request.query.toString(), `after=5&live=browser_view%3A${BROWSER.computerSessionId}`);
    assert.equal(stream.request.headers['authorization'], `Bearer ${harness.credentials.get() ?? ''}`);
    stream.write(': 预热\n\n');
    stream.send(HELLO, CAUGHT_UP);
    await sink.framesSoFar(2);
    assert.deepEqual([sink.frames, sink.ids], [[HELLO, CAUGHT_UP], [stream.streamId]]);
    assert.ok(sink.byteCalls() >= 2, '回应头和之后的字节都算收到字节');
    stream.end();
    assert.deepEqual(await sink.ended, { kind: 'closed' });
  });
});

test('[E-12] sse：非 2xx 交出 rejected（带 ApiError 与 Retry-After）；帧不合格交出 malformed', async () => {
  await withClient(async (harness) => {
    await signIn(harness);
    harness.api.on('stream.open', () => fail(429, 'too_many_streams', undefined, { 'Retry-After': '3' }));
    const limited = recorder();
    runSse(http(harness), cursor(0), limited);
    const end = await limited.ended;
    assert.ok(end.kind === 'rejected' && end.error.code === 'too_many_streams' && end.error.status === 429 && end.retryAfterMs === 3000);
    for (const text of ['event: x\ndata: {"kind":"bye"}\n\n', 'data: not json\n\n']) {
      harness.api.on('stream.open', () => ({ stream: true }));
      const opened = harness.api.nextStream();
      const sink = recorder();
      runSse(http(harness), cursor(0), sink);
      (await opened).write(text);
      assert.deepEqual(await sink.ended, { kind: 'malformed' }, text);
    }
  });
});

test('[E-12] sse：stop() 或 frame() 回 false 之后不再回调，连接关掉；连不上是 closed', async () => {
  await withClient(async (harness) => {
    await signIn(harness);
    const opened = harness.api.nextStream();
    const sink = recorder(() => false);
    runSse(http(harness), cursor(0), sink);
    const stream = await opened;
    stream.send(HELLO, CAUGHT_UP);
    await stream.closed;
    assert.deepEqual(sink.frames, [HELLO]);
    const second = harness.api.nextStream();
    const stopped = recorder();
    const run = runSse(http(harness), cursor(0), stopped);
    const other = await second;
    run.stop();
    await other.closed;
    assert.deepEqual(stopped.frames, []);
    harness.api.on('stream.open', () => ({ drop: true }));
    const dropped = recorder();
    runSse(http(harness), cursor(0), dropped);
    assert.deepEqual(await dropped.ended, { kind: 'closed' });
  });
});

test('[E-12] poll：GET /api/v1/poll?after=&wait=1000；第一次不带 X-Stream-Id，之后带上回应给的那个；回应体不合格是 malformed', async () => {
  await withClient(async (harness) => {
    await signIn(harness);
    const streamId = 'stm_00000000000000000000000009';
    let calls = 0;
    harness.api.on('stream.poll', () => {
      calls += 1;
      if (calls === 1) return ok({ frames: [HELLO, CAUGHT_UP], cursor: 0 }, { 'X-Stream-Id': streamId });
      if (calls === 2) return ok({ frames: [{ kind: 'heartbeat', serverTime: 2000, headSeq: 0 }], cursor: 0 });
      return ok({ frames: 'oops', cursor: 0 });
    });
    let after = 0;
    let known: `stm_${string}` | undefined;
    const sink = recorder();
    const first = harness.api.next('stream.poll');
    runPoll(http(harness), { after: () => after, streamId: () => known, live: () => [] }, {
      ...sink,
      streamId: (id) => {
        known = id;
        sink.streamId(id);
      },
      frame: (frame) => {
        after = 3;
        return sink.frame(frame);
      },
    });
    const request = await first;
    assert.deepEqual([request.query.toString(), request.headers['x-stream-id']], ['after=0&wait=1000', undefined]);
    assert.deepEqual(await sink.ended, { kind: 'malformed' });
    assert.deepEqual(sink.frames.map((frame) => frame.kind), ['hello', 'caught_up', 'heartbeat']);
    const later = harness.api.received.filter((received) => received.name === 'stream.poll').slice(1);
    assert.deepEqual(later.map((received) => [received.query.get('after'), received.headers['x-stream-id']]), [['3', streamId], ['3', streamId]]);
  });
});
