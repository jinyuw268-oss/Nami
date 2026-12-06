// A push stream (08 Section 8.3 1 to 4,6 moves): no beginning of the writing end for false host and memory.
import assert from 'node:assert/strict';
import test from 'node:test';
import { FakeClock } from '@product/testkit';
import { EventStream, STREAM_FLOW, type StreamEnd } from '../src/index.js';
import { FakeHost } from './fake-host.js';
import { MemoryWriter } from './stream-support.js';

interface Opened { clock: FakeClock; host: FakeHost; writer: MemoryWriter; stream: EventStream; ended: Promise<StreamEnd>; valid: { value: boolean } }

async function open(events: number, after: number, primeBytes = 0): Promise<Opened> {
  const clock = new FakeClock();
  const host = new FakeHost(clock);
  await host.append(events);
  const writer = new MemoryWriter();
  const valid = { value: true };
  const stream = new EventStream({
    clock, host, after, primeBytes, recheck: () => valid.value,
    hello: { protocol: 1, projectionVersion: 'p1', transport: 'loopback', session: { scope: 'desktop' }, clock: { kind: 'live' }, warnings: [] },
  }, writer);
  const ended = stream.run();
  await clock.advance(0);
  return { clock, host, writer, stream, ended, valid };
}

/** Write count-Long, wait till it's flowing.*/
async function push({ host, clock }: Opened, count: number): Promise<void> {
  await host.append(count);
  await clock.advance(0);
}

test('[E-14] 8.3 第 1、2 步：先 retry 与 hello，补发到 hello 的末尾再 caught_up，之后实时推；只有事件帧带 id；不比末尾小时直接 caught_up', async () => {
  const opened = await open(3, 1);
  await push(opened, 1);
  const { writer } = opened;
  assert.deepEqual(writer.kinds(), ['hello', 'event:2', 'event:3', 'caught_up:3', 'event:4']);
  assert.ok(writer.chunks[0]?.startsWith('retry: 2000\n\n'));
  const hello = writer.frames()[0];
  assert.ok(hello?.kind === 'hello');
  assert.deepEqual([hello.headSeq, hello.transport, hello.session.scope, hello.clock.kind, hello.projectionVersion], [3, 'loopback', 'desktop', 'live', 'p1']);
  assert.equal(writer.chunks.filter((chunk) => chunk.startsWith('id: ')).length, 3);
  assert.deepEqual((await open(3, 3)).writer.kinds(), ['hello', 'caught_up:3']);
  assert.match((await open(0, 0, 130)).writer.chunks[0] ?? '', /^retry: 2000\n\n(:x{62}\n){2}:\n$/);
});

test('[E-14] 8.3 第 3 步：没有别的帧时每秒一条心跳，带此刻的末尾；发过别的帧就重新计时', async () => {
  const opened = await open(0, 0);
  const { clock, writer } = opened;
  await clock.advance(STREAM_FLOW.heartbeatMs);
  assert.deepEqual(writer.kinds(), ['hello', 'caught_up:0', 'heartbeat']);
  await clock.advance(500);
  await push(opened, 1);
  await clock.advance(500);
  assert.deepEqual(writer.kinds().slice(3), ['event:1']);
  await clock.advance(500);
  const last = writer.frames().at(-1);
  assert.equal(last?.kind === 'heartbeat' ? last.headSeq : undefined, 1);
});

test('[E-14] 8.3 第 4 步：写缓冲满时排队、清空后按序补写；排队超过 1 万条就发 resync（too_far_behind）并关闭、退订', async () => {
  const slow = await open(0, 0);
  slow.writer.full = true;
  await push(slow, 3);
  assert.deepEqual(slow.writer.kinds(), ['hello', 'caught_up:0', 'event:1'], '把缓冲写满的那一帧照样收下，之后的才排队');
  slow.writer.drain();
  assert.deepEqual(slow.writer.kinds(), ['hello', 'caught_up:0', 'event:1', 'event:2', 'event:3']);
  const stuck = await open(0, 0);
  stuck.writer.full = true;
  await push(stuck, STREAM_FLOW.maxQueuedEvents + 1);
  assert.equal(stuck.writer.ended, false, '第一条写进了缓冲，排着的正好 1 万条，还不算落后太多');
  await push(stuck, 1);
  assert.equal(await stuck.ended, 'too_far_behind');
  assert.deepEqual(stuck.writer.frames().at(-1), { kind: 'resync', reason: 'too_far_behind' });
  assert.deepEqual([stuck.writer.ended, stuck.host.subscribers(), stuck.clock.pending()], [true, 0, 0]);
});

test('[E-14] 8.3 第 6 步：凭据复查为否时下一次醒来就关；对方断开也关；关了就退订、不再写', async () => {
  const revoked = await open(0, 0);
  revoked.valid.value = false;
  await revoked.clock.advance(STREAM_FLOW.heartbeatMs);
  assert.equal(await revoked.ended, 'credentials');
  assert.deepEqual(revoked.writer.kinds(), ['hello', 'caught_up:0']);
  const gone = await open(0, 0);
  gone.writer.hangUp();
  assert.equal(await gone.ended, 'client_closed');
  await push(gone, 1);
  assert.deepEqual([gone.writer.kinds().length, gone.host.subscribers(), gone.clock.pending()], [2, 0, 0]);
});

test('[E-14] 8.3 第 8 步：停止时不再收新事件，已排队的帧发完再关；对方中途断开就丢掉剩下的', async () => {
  const slow = await open(0, 0);
  slow.writer.full = true;
  await push(slow, 3);
  slow.stream.close('stopping');
  assert.equal(await slow.ended, 'stopping');
  assert.deepEqual([slow.writer.ended, slow.host.subscribers(), slow.clock.pending()], [false, 0, 0], '还有排队的帧，先不关写端');
  await push(slow, 1);
  slow.writer.drain();
  assert.deepEqual(slow.writer.kinds(), ['hello', 'caught_up:0', 'event:1', 'event:2', 'event:3'], '停止后来的事件不再发');
  assert.equal(slow.writer.ended, true);
  const idle = await open(0, 0);
  idle.stream.close('stopping');
  assert.equal(idle.writer.ended, true, '没有排队的就马上关');
  const gone = await open(0, 0);
  gone.writer.full = true;
  await push(gone, 2);
  gone.stream.close('stopping');
  gone.writer.hangUp();
  gone.writer.drain();
  assert.deepEqual(gone.writer.kinds(), ['hello', 'caught_up:0', 'event:1']);
});
