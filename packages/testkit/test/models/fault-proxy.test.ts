import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Clock } from '@product/contracts';
import { connect } from 'node:net';
import { startFaultProxy, startFixtureServer, type CaptureResponse, type Fault, type FixtureServer } from '../../src/models/index.js';

const REQUEST = 'POST /v1/messages HTTP/1.1\r\nhost: 127.0.0.1\r\ncontent-type: application/json\r\ncontent-length: 2\r\nconnection: close\r\n\r\n{}';
const CHUNKS = ['event: a\ndata: {"n":1}\n\n', 'event: b\ndata: {"n":2}\n\n', 'event: c\ndata: {"n":3}\n\n'];
const SSE: CaptureResponse = { status: 200, headers: { 'content-type': 'text/event-stream' },
  chunks: CHUNKS.map((text, i) => ({ t: i * 10, bytes: Buffer.from(text) })) };

// The test only depends on how long it takes, when it's released.now I can't.
const clockOf = (sleep: (ms: number) => Promise<void>): Clock => ({ now: () => 0, sleep: (ms) => sleep(ms) });

interface Exchange { bytes: Buffer; error?: string }

// Byte in the original, byte out in the original, without HTTP Client, you can see where it's broken.
function exchange(port: number, onData?: (all: Buffer) => void): Promise<Exchange> {
  return new Promise((resolve) => {
    const pieces: Buffer[] = [];
    let error: string | undefined;
    const socket = connect(port, '127.0.0.1', () => socket.write(REQUEST));
    socket.on('data', (piece: Buffer) => { pieces.push(piece); onData?.(Buffer.concat(pieces)); });
    socket.on('error', (err: NodeJS.ErrnoException) => { error = err.code ?? err.message; });
    socket.on('close', () => resolve(error === undefined ? { bytes: Buffer.concat(pieces) } : { bytes: Buffer.concat(pieces), error }));
  });
}

async function withProxy(faults: readonly Fault[], body: (ctx: { port: number; upstream: FixtureServer; sleeps: number[] }) => Promise<void>,
  sleep?: (ms: number) => Promise<void>): Promise<void> {
  const upstream = await startFixtureServer({ responses: [SSE, SSE], clock: clockOf(async () => undefined) });
  const sleeps: number[] = [];
  const proxy = await startFaultProxy({ target: { port: upstream.port }, faults,
    clock: clockOf(sleep ?? (async (ms) => { sleeps.push(ms); })) });
  try {
    assert.match(proxy.url, /^http:\/\/127\.0\.0\.1:\d+$/);
    await body({ port: proxy.port, upstream, sleeps });
  } finally {
    await proxy.close();
    await upstream.close();
  }
}

async function direct(): Promise<Buffer> {
  const upstream = await startFixtureServer({ responses: [SSE], clock: clockOf(async () => undefined) });
  try {
    return (await exchange(upstream.port)).bytes;
  } finally {
    await upstream.close();
  }
}

test('pass：字节原样转发；超出 faults 的连接照常转发', async () => {
  const expected = await direct();
  await withProxy([{ kind: 'pass' }], async ({ port }) => {
    assert.deepEqual((await exchange(port)).bytes, expected);
    assert.deepEqual((await exchange(port)).bytes, expected);
  });
});

test('reset：连接立刻被重置，客户端收不到字节，请求不到夹具服务器', async () => {
  await withProxy([{ kind: 'reset' }], async ({ port, upstream }) => {
    const got = await exchange(port);
    assert.equal(got.bytes.length, 0);
    // Client is only connected to write a request: RST Write in the paper first.EPIPE Read the paper later.ECONNRESET It's the same reset.
    assert.ok(got.error === 'ECONNRESET' || got.error === 'EPIPE', String(got.error));
    assert.equal(upstream.requests.length, 0);
  });
});

test('blackhole：收下请求不回，也不转给夹具服务器；代理关闭时才断', async () => {
  const upstream = await startFixtureServer({ responses: [SSE], clock: clockOf(async () => undefined) });
  const proxy = await startFaultProxy({ target: { port: upstream.port }, faults: [{ kind: 'blackhole' }], clock: clockOf(async () => undefined) });
  const pending = exchange(proxy.port);
  await proxy.received(0, Buffer.byteLength(REQUEST));
  assert.equal(upstream.requests.length, 0);
  await proxy.close();
  const got = await pending;
  assert.equal(got.bytes.length, 0);
  await upstream.close();
});

test('cut_after bytes：恰好转发前 N 个字节后断开；end 为 reset 时客户端看到 ECONNRESET', async () => {
  const expected = await direct();
  await withProxy([{ kind: 'cut_after', bytes: 150 }, { kind: 'cut_after', bytes: 150, end: 'reset' }], async ({ port }) => {
    const closed = await exchange(port);
    assert.deepEqual(closed.bytes, expected.subarray(0, 150));
    assert.equal(closed.error, undefined);
    const reset = await exchange(port);
    assert.ok(reset.bytes.length <= 150);
    assert.equal(reset.error, 'ECONNRESET');
  });
});

test('cut_after ms：从收到第一个回复字节起等 ms（经 sleep），到点就断，之后的字节不再转发', async () => {
  let fire: () => void = () => undefined;
  const timer = new Promise<void>((resolve) => { fire = resolve; });
  const asked: number[] = [];
  const held: CaptureResponse = { ...SSE, chunks: [{ t: 0, bytes: Buffer.from(CHUNKS[0] ?? '') }, { t: 5000, bytes: Buffer.from(CHUNKS[1] ?? '') }] };
  const upstream = await startFixtureServer({ responses: [held], clock: clockOf((ms) => (ms === 0 ? Promise.resolve() : new Promise<void>(() => undefined))) });
  const proxy = await startFaultProxy({ target: { port: upstream.port }, faults: [{ kind: 'cut_after', ms: 30000 }],
    clock: clockOf((ms) => { asked.push(ms); return timer; }) });
  const got = await exchange(proxy.port, (all) => { if (all.includes(CHUNKS[0] ?? '')) fire(); });
  assert.deepEqual(asked, [30000]);
  assert.ok(got.bytes.toString('latin1').includes(CHUNKS[0] ?? ''));
  assert.ok(!got.bytes.toString('latin1').includes(CHUNKS[1] ?? ''));
  await proxy.close();
  await upstream.close();
});

test('slow：每次最多写 bytesPerWrite 个字节，两次之间经 sleep 等 gapMs；内容不变', async () => {
  const expected = await direct();
  await withProxy([{ kind: 'slow', bytesPerWrite: 64, gapMs: 250 }], async ({ port, sleeps }) => {
    assert.deepEqual((await exchange(port)).bytes, expected);
    assert.ok(sleeps.length >= Math.ceil(expected.length / 64) - 1);
    assert.ok(sleeps.every((ms) => ms === 250));
  });
});

const ERROR_FRAME = 'event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n';

function splitResponse(raw: Buffer): { head: string; body: string } {
  const at = raw.indexOf('\r\n\r\n');
  return { head: raw.subarray(0, at).toString('latin1'), body: raw.subarray(at + 4).toString('utf8') };
}

test('stream_error：照转响应头（去掉分块编码，改为读到连接关闭），回复体转到第 N 个字节后插入错误帧并断开', async () => {
  const first = Buffer.byteLength(CHUNKS[0] ?? '');
  await withProxy([{ kind: 'stream_error', afterBodyBytes: first + 6, frame: ERROR_FRAME }], async ({ port }) => {
    const { head, body } = splitResponse((await exchange(port)).bytes);
    assert.match(head, /^HTTP\/1\.1 200 /);
    assert.match(head, /\r\ncontent-type: text\/event-stream/i);
    assert.doesNotMatch(head, /transfer-encoding|content-length/i);
    assert.match(head, /\r\nconnection: close/i);
    assert.equal(body, `${CHUNKS[0] ?? ''}${(CHUNKS[1] ?? '').slice(0, 6)}${ERROR_FRAME}`);
  });
});

test('stream_error：夹具服务器的回复比 N 短时，回复体全部转完后在断开前插入错误帧', async () => {
  await withProxy([{ kind: 'stream_error', afterBodyBytes: 1_000_000, frame: ERROR_FRAME }], async ({ port }) => {
    assert.equal(splitResponse((await exchange(port)).bytes).body, `${CHUNKS.join('')}${ERROR_FRAME}`);
  });
});

test('status：代理自己回指定的状态码、头和响应体，请求不到夹具服务器', async () => {
  const body = '{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}';
  await withProxy([{ kind: 'status', status: 529, body, headers: { 'retry-after': '2' } }], async ({ port, upstream }) => {
    const text = (await exchange(port)).bytes.toString('utf8');
    assert.match(text, /^HTTP\/1\.1 529 /);
    assert.match(text, /\r\nretry-after: 2\r\n/);
    assert.ok(text.includes(`\r\ncontent-length: ${Buffer.byteLength(body)}\r\n`));
    assert.ok(text.endsWith(`\r\n\r\n${body}`));
    assert.equal(upstream.requests.length, 0);
  });
});
