import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { StreamFrame } from '@product/protocol';
import type { StreamHandle } from '../src/index.js';
import { ok } from './support/fake-local-api.js';
import { signIn, withClient, type Harness } from './support/harness.js';

const HELLO: StreamFrame = {
  kind: 'hello', protocol: 1, serverTime: 1000, headSeq: 0, projectionVersion: 'p1', transport: 'loopback', session: { scope: 'desktop' },
  components: { components: [], assembly: { source: 'data_dir', revision: 1, drift: false } }, clock: { kind: 'live' }, warnings: [],
};
const HEARTBEAT: StreamFrame = { kind: 'heartbeat', serverTime: 2000, headSeq: 0 };

function offer({ api }: Harness, transports: readonly string[]): void {
  api.on('service.info', () => ok({ version: '0.1.0', apiVersion: 1, mode: 'desktop', startedAt: 1, projectionVersion: 'p1', catalogVersion: 'c1', headSeq: 0, transports }));
}

/** When this stream gives up the first count Some kind of frame.*/
function framesOf(stream: StreamHandle, kind: StreamFrame['kind'], count: number): Promise<void> {
  let seen = 0;
  return new Promise((resolve) => {
    stream.onFrame((frame) => {
      if (frame.kind === kind && (seen += 1) === count) resolve();
    });
  });
}

test('[E-12] openStream 默认 auto：按 service.info.transports 的顺序试，只给 poll 就用长轮询；显式要 ws 是调用方的缺陷', async () => {
  await withClient(async (harness) => {
    await signIn(harness);
    const { api, client } = harness;
    offer(harness, ['poll']);
    let polls = 0;
    api.on('stream.poll', () => ((polls += 1) === 1 ? ok({ frames: [HELLO, { kind: 'caught_up', seq: 0 }], cursor: 0 }, { 'X-Stream-Id': 'stm_00000000000000000000000007' }) : { hang: true }));
    const second = new Promise<void>((resolve) => {
      // Different: Results are as follows: resolve Here.second Outside.await second The chain claims that failure will be an unresolved rejection, and that the government will not allow the government to take action.node:test And write it down as a failure.
      void api.next('stream.poll').then(() => api.next('stream.poll')).then((request) => {
        assert.equal(request.headers['x-stream-id'], 'stm_00000000000000000000000007');
        resolve();
      });
    });
    const stream = client.openStream({ after: 0 });
    await second;
    assert.equal(stream.state().kind, 'live');
    assert.equal(api.count('stream.open'), 0);
    stream.close();
    assert.throws(() => client.openStream({ after: 0, transport: 'ws' }), /ws/);
  });
});

test('[E-12] auto 试 sse：5 秒没收到 hello 就退到 poll 并记住，下一次 openStream 直接用 poll（08 第 8.5 节；阈值在 pending.ts）', async () => {
  await withClient(async (harness) => {
    await signIn(harness);
    const { api, client, clock } = harness;
    offer(harness, ['sse', 'poll']);
    api.on('stream.poll', () => ({ hang: true }));
    const first = api.nextStream();
    const stream = client.openStream({ after: 0 });
    await first;
    const retried = api.nextStream();
    clock.advance(3000);
    clock.advance(0);
    await retried;
    const polled = api.next('stream.poll');
    clock.advance(1999);
    assert.equal(api.count('stream.poll'), 0);
    clock.advance(1);
    await polled;
    stream.close();
    const again = api.next('stream.poll');
    const next = client.openStream({ after: 0 });
    await again;
    next.close();
    assert.equal(api.count('stream.open'), 2);
  });
});

test('[E-12] auto 用 sse 时心跳成批到达（连续 3 个、相邻间隔都不到 250 毫秒）就退到 poll；1 秒一个的不退', async () => {
  await withClient(async (harness) => {
    await signIn(harness);
    const { api, client, clock } = harness;
    offer(harness, ['sse', 'poll']);
    api.on('stream.poll', () => ({ hang: true }));
    const opened = api.nextStream();
    const stream = client.openStream({ after: 0 });
    const server = await opened;
    server.send(HELLO, { kind: 'caught_up', seq: 0 });
    for (let beat = 1; beat <= 4; beat += 1) {
      const arrived = framesOf(stream, 'heartbeat', 1);
      clock.advance(1000);
      server.send(HEARTBEAT);
      await arrived;
    }
    assert.equal(api.count('stream.poll'), 0);
    const polled = api.next('stream.poll');
    server.send(HEARTBEAT, HEARTBEAT, HEARTBEAT);
    await polled;
    await server.closed;
    stream.close();
  });
});
