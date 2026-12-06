import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Clock } from '@product/contracts';
import { readdir } from 'node:fs/promises';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';
import { loadCapture, parseCaptureLines, startFixtureServer, type CaptureResponse } from '../../src/models/index.js';

const CAPTURES = fileURLToPath(new URL('../../../../../fixtures/stream-captures/', import.meta.url));

interface Received { status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }

function post(url: string, body: string, onData?: (piece: Buffer) => void): Promise<Received> {
  return new Promise((resolve, reject) => {
    const req = request(url, { method: 'POST', agent: false, headers: { 'content-type': 'application/json' } }, (res) => {
      const pieces: Buffer[] = [];
      res.on('data', (piece: Buffer) => { pieces.push(piece); onData?.(piece); });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(pieces) }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(body);
  });
}

const noWait = (log: number[]) => async (ms: number): Promise<void> => { log.push(ms); };

// The test only depends on how long it takes, when it's released.now I can't.
const clockOf = (sleep: (ms: number) => Promise<void>): Clock => ({ now: () => 0, sleep: (ms) => sleep(ms) });

test('parseCaptureLines：每行 {t, chunk, b64?}，b64 的块按 base64 解成字节', () => {
  const parsed = parseCaptureLines('{"t":0,"chunk":"a"}\n{"t":5,"chunk":"8J+Riw==","b64":true}\n');
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.value.map((c) => c.t), [0, 5]);
  assert.equal(Buffer.concat(parsed.value.map((c) => c.bytes)).toString('utf8'), 'a👋');
});

test('parseCaptureLines：t 倒退、键不认识、不是 JSON 都报问题并指出第几行，不抛错', () => {
  const back = parseCaptureLines('{"t":5,"chunk":"a"}\n{"t":4,"chunk":"b"}\n');
  assert.equal(back.ok, false);
  if (!back.ok) assert.match(back.issues[0]?.path ?? '', /^line 2/);
  const extra = parseCaptureLines('{"t":0,"chunk":"a","x":1}\n');
  assert.equal(extra.ok, false);
  const broken = parseCaptureLines('{"t":0,\n');
  assert.equal(broken.ok, false);
  if (!broken.ok) assert.match(broken.issues[0]?.path ?? '', /^line 1/);
});

test('loadCapture：仓库里的流夹具都能读，状态码与响应头取自 .meta.json', async () => {
  const names = (await readdir(CAPTURES)).filter((f) => f.endsWith('.meta.json')).map((f) => f.slice(0, -'.meta.json'.length));
  assert.ok(names.length > 0);
  for (const name of names) {
    const capture = await loadCapture(CAPTURES, name);
    assert.ok(capture.chunks.length > 0, name);
  }
  const http402 = await loadCapture(CAPTURES, 'handwritten-openai_chat-http-402');
  assert.equal(http402.status, 402);
  assert.equal(http402.headers['content-type'], 'application/json');
});

test('夹具服务器只听 127.0.0.1，按 t 的差值等待后原样吐出字节，状态码和头照 meta', async () => {
  const capture = await loadCapture(CAPTURES, 'handwritten-anthropic_messages-sse-framing');
  const waits: number[] = [];
  const server = await startFixtureServer({ responses: [capture], clock: clockOf(noWait(waits)) });
  try {
    assert.match(server.url, /^http:\/\/127\.0\.0\.1:\d+$/);
    const got = await post(`${server.url}/v1/messages`, '{"model":"m"}');
    assert.equal(got.status, 200);
    assert.equal(got.headers['content-type'], 'text/event-stream');
    assert.deepEqual(got.body, Buffer.concat(capture.chunks.map((c) => c.bytes)));
    const expected = capture.chunks.map((c, i) => c.t - (i === 0 ? 0 : capture.chunks[i - 1]?.t ?? 0));
    assert.deepEqual(waits, expected);
  } finally {
    await server.close();
  }
});

test('夹具服务器在 sleep 放行之前不发下一块：第一块先到，放行后才有第二块', async () => {
  const first: CaptureResponse = { status: 200, headers: { 'content-type': 'text/event-stream' }, chunks: [
    { t: 0, bytes: Buffer.from('one\n') }, { t: 1000, bytes: Buffer.from('two\n') }] };
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const server = await startFixtureServer({ responses: [first], clock: clockOf((ms) => (ms === 0 ? Promise.resolve() : gate)) });
  try {
    const seen: string[] = [];
    let firstArrived: () => void = () => undefined;
    const arrived = new Promise<void>((resolve) => { firstArrived = resolve; });
    const done = post(server.url, '{}', (piece) => { seen.push(piece.toString('utf8')); firstArrived(); });
    await arrived;
    assert.deepEqual(seen, ['one\n']);
    release();
    const got = await done;
    assert.equal(got.body.toString('utf8'), 'one\ntwo\n');
  } finally {
    await server.close();
  }
});

test('夹具服务器记下每个请求（方法、路径、头、请求体原文），按顺序给出下一份回复；用完回 599 并记下', async () => {
  const one: CaptureResponse = { status: 200, headers: { 'content-type': 'text/plain' }, chunks: [{ t: 0, bytes: Buffer.from('ok') }] };
  const server = await startFixtureServer({ responses: [one], clock: clockOf(noWait([])) });
  try {
    const a = await post(`${server.url}/chat/completions`, '{"messages":[]}');
    const b = await post(`${server.url}/chat/completions`, '{"again":true}');
    assert.equal(a.body.toString('utf8'), 'ok');
    assert.equal(b.status, 599);
    assert.deepEqual(server.requests.map((r) => [r.method, r.path, r.body.toString('utf8'), r.served]),
      [['POST', '/chat/completions', '{"messages":[]}', true], ['POST', '/chat/completions', '{"again":true}', false]]);
    assert.equal(server.requests[0]?.headers['content-type'], 'application/json');
  } finally {
    await server.close();
  }
});

test('close() 取消还在 Clock.sleep 里等的回放：传给 sleep 的 signal 被触发', async () => {
  const held: CaptureResponse = { status: 200, headers: { 'content-type': 'text/event-stream' }, chunks: [
    { t: 0, bytes: Buffer.from('one\n') }, { t: 60_000, bytes: Buffer.from('two\n') }] };
  const signals: AbortSignal[] = [];
  let waiting: () => void = () => undefined;
  const asleep = new Promise<void>((resolve) => { waiting = resolve; });
  const clock: Clock = { now: () => 0, sleep: (ms, signal) => {
    if (ms === 0) return Promise.resolve();
    signals.push(signal);
    waiting();
    return new Promise<void>((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  } };
  const server = await startFixtureServer({ responses: [held], clock });
  const done = post(server.url, '{}').then(() => 'ended', (error: unknown) => (error instanceof Error ? 'aborted' : 'other'));
  await asleep;
  await server.close();
  assert.equal(signals.length, 1);
  assert.equal(signals[0]?.aborted, true);
  assert.ok(['ended', 'aborted'].includes(await done));
});
