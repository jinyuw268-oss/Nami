// createGateway Connect to the real loop port (only listening 127.0.0.1 ports are allocated by the system): LocalApi Four ways to start a password exchange, check the host, push the stream.hello.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { request as httpRequest } from 'node:http';
import path from 'node:path';
import { API_VERSION, json, parseJson, pollResponse, streamFrame, type JsonValue } from '@product/protocol';
import { FakeClock, SeededIds, tempDir } from '@product/testkit';
import { createGateway, PAGE_CSP } from '../src/index.js';
import { FakeHost } from './fake-host.js';
import { countingRandom, FakeDevices, MemoryLog, Recorder } from './support.js';

const BOOT = `lgc_${'b'.repeat(43)}`;

/** _Other Organiser JSON It's a test failure.*/
function at(text: string, ...path: string[]): JsonValue | undefined {
  const parsed = parseJson(text, json());
  if (!parsed.ok) throw new Error(`回应体不是 JSON：${text.slice(0, 80)}`);
  let value: JsonValue | undefined = parsed.value;
  for (const key of path) value = value !== null && typeof value === 'object' && !Array.isArray(value) ? value[key] : undefined;
  return value;
}

function gatewayHarness(uiDir?: string) {
  const clock = new FakeClock();
  const host = new FakeHost(clock);
  const log = new MemoryLog();
  const recorder = new Recorder();
  const gateway = createGateway({
    clock, ids: new SeededIds({ seed: 5, clock }), secureRandom: countingRandom(), host, record: recorder, devices: new FakeDevices(), log,
    projectionVersion: 'p1', ...(uiDir === undefined ? {} : { uiDir }),
  });
  return { clock, host, log, recorder, gateway };
}

interface Reply { status: number; headers: Record<string, string | string[] | undefined>; text: string }

/** Use node:http Directly, Host The head can write itself.fetch No change.*/
function send(port: number, method: string, path: string, headers: Record<string, string> = {}, body?: unknown): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = httpRequest({
      host: '127.0.0.1', port, method, path,
      headers: { ...(payload === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        text += chunk;
      });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end(payload);
  });
}

test('[E-14] createGateway：start 只在 127.0.0.1 上监听，回 apiVersion 与端口；启动口令换会话，带会话查宿主', async () => {
  const { host, gateway } = gatewayHarness();
  const started = await gateway.start({ dataDir: 'out/tmp/gw-start', mode: 'desktop' });
  try {
    assert.equal(started.apiVersion, API_VERSION);
    assert.ok(started.port > 0);
    await gateway.registerBootSecret(BOOT);
    const exchanged = await send(started.port, 'POST', '/api/v1/session', {}, { loginCode: BOOT });
    assert.equal(exchanged.status, 200, exchanged.text);
    const token = at(exchanged.text, 'token');
    assert.equal(typeof token, 'string');
    const auth = { authorization: `Bearer ${String(token)}` };
    const teams = await send(started.port, 'GET', '/api/v1/team-templates', auth);
    assert.deepEqual([teams.status, at(teams.text), teams.headers['x-api-version']], [200, { name: 'team.list' }, String(API_VERSION)]);
    assert.deepEqual(host.calls.map((call) => [call.name, call.actor]), [['team.list', { kind: 'user' }]]);
    const again = await send(started.port, 'POST', '/api/v1/session', {}, { loginCode: BOOT });
    assert.equal(again.status, 401, '启动口令只能用一次');
    const foreign = await send(started.port, 'GET', '/api/v1/whoami', { ...auth, host: `evil.example:${started.port}` });
    assert.deepEqual([foreign.status, at(foreign.text, 'error', 'code')], [403, 'bad_host']);
  } finally {
    await gateway.stop({ reason: 'user', graceMs: 0 });
  }
  await assert.rejects(send(started.port, 'GET', '/api/v1/whoami'), '停了以后连不上');
});

test('[E-14] mintLoginCode：缺省给窗口、60 秒；换到的会话 holder 跟着走；请求体超过上限回 413', async () => {
  const { clock, gateway } = gatewayHarness();
  const { port } = await gateway.start({ dataDir: 'out/tmp/gw-mint', mode: 'standalone' });
  try {
    const minted = await gateway.mintLoginCode({ holder: 'shell' });
    assert.equal(minted.expiresAt, clock.now() + 60_000);
    const exchanged = await send(port, 'POST', '/api/v1/session', {}, { loginCode: minted.code });
    assert.equal(at(exchanged.text, 'holder'), 'shell');
    const big = await send(port, 'POST', '/api/v1/session', {}, { loginCode: 'x'.repeat(300 * 1024) });
    assert.deepEqual([big.status, at(big.text, 'error', 'code')], [413, 'payload_too_large']);
  } finally {
    await gateway.stop({ reason: 'user', graceMs: 0 });
  }
});

/** Open a push stream: hand over the response when it's over, read the text to the connection shut down.*/
function openStream(port: number, token: string): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; text: Promise<string> }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, method: 'GET', path: '/api/v1/stream?after=0', headers: { authorization: `Bearer ${token}` } }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        text += chunk;
      });
      const ended = new Promise<string>((done) => {
        res.on('end', () => done(text));
      });
      resolve({ status: res.statusCode ?? 0, headers: res.headers, text: ended });
    });
    req.on('error', reject);
    req.end();
  });
}

test('[E-12] 推送流经回环监听器：SSE 回应头带 X-Stream-Id，先写 hello；stop 时流照常结束（宽限期内不硬断）', async () => {
  const { gateway } = gatewayHarness();
  const { port } = await gateway.start({ dataDir: 'out/tmp/gw-stream', mode: 'desktop' });
  await gateway.registerBootSecret(BOOT);
  const token = String(at((await send(port, 'POST', '/api/v1/session', {}, { loginCode: BOOT })).text, 'token'));
  const opened = await openStream(port, token);
  await gateway.stop({ reason: 'user', graceMs: 1000 });
  assert.equal(opened.status, 200);
  assert.match(String(opened.headers['x-stream-id']), /^stm_/);
  assert.match(String(opened.headers['content-type']), /^text\/event-stream/);
  const first = (await opened.text).split('\n').find((line) => line.startsWith('data: '));
  const frame = first === undefined ? undefined : parseJson(first.slice('data: '.length), streamFrame);
  assert.equal(frame?.ok === true ? frame.value.kind : undefined, 'hello');
});

test('[E-14] 经监听器的请求都记访问日志（路径不带查询串）；被 Host 挡下的写 api.auth_rejected，停止时交出没满一分钟的那批', async () => {
  const { log, recorder, gateway } = gatewayHarness();
  const { port } = await gateway.start({ dataDir: 'out/tmp/gw-access', mode: 'desktop' });
  await gateway.registerBootSecret(BOOT);
  await send(port, 'POST', '/api/v1/session?probe=1', {}, { loginCode: BOOT });
  await send(port, 'GET', '/api/v1/whoami', { host: `evil.example:${port}` });
  await gateway.stop({ reason: 'user', graceMs: 0 });
  const access = log.lines.filter((line) => line.msg === 'access').map((line) => line.fields);
  assert.deepEqual(access[0], { listener: 'loopback', credential: 'none', method: 'POST', route: 'session.exchange', path: '/api/v1/session', status: 200, ms: 0 });
  assert.deepEqual(access[1]?.['code'], 'bad_host');
  const rejected = recorder.drafts.filter((draft) => draft.type === 'api.auth_rejected').map((draft) => draft.data);
  assert.deepEqual(rejected, [{ route: 'unmatched', reason: 'bad_host', addr: '127.0.0.1', listener: 'loopback', count: 1 }]);
});

test('[E-12] 长轮询经回环监听器：体是 { frames, cursor }，第一次带 hello 并在响应头给 X-Stream-Id', async () => {
  const { gateway } = gatewayHarness();
  const { port } = await gateway.start({ dataDir: 'out/tmp/gw-poll', mode: 'desktop' });
  try {
    await gateway.registerBootSecret(BOOT);
    const token = String(at((await send(port, 'POST', '/api/v1/session', {}, { loginCode: BOOT })).text, 'token'));
    const polled = await send(port, 'GET', '/api/v1/poll?after=0', { authorization: `Bearer ${token}` });
    const page = parseJson(polled.text, pollResponse);
    assert.deepEqual([polled.status, page.ok ? page.value.frames.map((frame) => frame.kind) : polled.text, page.ok ? page.value.cursor : -1], [200, ['hello', 'caught_up'], 0]);
    assert.match(String(polled.headers['x-stream-id']), /^stm_/);
  } finally {
    await gateway.stop({ reason: 'user', graceMs: 0 });
  }
});

test('[E-14] 页面经回环监听器：GET / 回 index.html 带 CSP；HEAD 只有头没有体（08 第 6.2、9.3 节）', async () => {
  const dir = tempDir('gw-ui');
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html>');
  const { gateway } = gatewayHarness(dir);
  const { port } = await gateway.start({ dataDir: 'out/tmp/gw-ui', mode: 'desktop' });
  try {
    const got = await send(port, 'GET', '/');
    assert.deepEqual([got.status, got.text, got.headers['content-type'], got.headers['content-security-policy']], [200, '<!doctype html>', 'text/html; charset=utf-8', PAGE_CSP]);
    const head = await send(port, 'HEAD', '/');
    assert.deepEqual([head.status, head.text, head.headers['content-length']], [200, '', '15']);
  } finally {
    await gateway.stop({ reason: 'user', graceMs: 0 });
  }
});

async function helloWarnings(dataDir: string): Promise<JsonValue | undefined> {
  const { gateway } = gatewayHarness();
  const { port } = await gateway.start({ dataDir, mode: 'desktop' });
  try {
    await gateway.registerBootSecret(BOOT);
    const token = String(at((await send(port, 'POST', '/api/v1/session', {}, { loginCode: BOOT })).text, 'token'));
    const page = parseJson((await send(port, 'GET', '/api/v1/poll?after=0', { authorization: `Bearer ${token}` })).text, pollResponse);
    const hello = page.ok ? page.value.frames.find((frame) => frame.kind === 'hello') : undefined;
    return hello?.kind === 'hello' ? hello.warnings : undefined;
  } finally {
    await gateway.stop({ reason: 'user', graceMs: 0 });
  }
}

test('[ST-1.9] 启动时查数据目录权限（08 第 8.3 节第 1 步、9.1 节；10 SR-09）：别的用户读得到时 hello.warnings 带 data_dir_permissions', async () => {
  const dir = tempDir('gw-perm');
  fs.chmodSync(dir, 0o700);
  fs.writeFileSync(path.join(dir, 'journal.db'), 'x', { mode: 0o644 });
  assert.deepEqual(await helloWarnings(dir), [], '目录只给自己，里面的文件别人进不来，不算');
  fs.chmodSync(dir, 0o755);
  assert.deepEqual(await helloWarnings(dir), ['data_dir_permissions'], '目录别人读得到');
  fs.chmodSync(dir, 0o711);
  assert.deepEqual(await helloWarnings(dir), ['data_dir_permissions'], '目录别人进得来，里面的文件别人读得到');
  fs.chmodSync(path.join(dir, 'journal.db'), 0o600);
  fs.mkdirSync(path.join(dir, 'blobs'), { mode: 0o700 });
  fs.writeFileSync(path.join(dir, 'blobs', 'b1'), 'x', { mode: 0o666 });
  assert.deepEqual(await helloWarnings(dir), [], '能进来但每一项都只给自己；更深处的进不去');
  fs.chmodSync(path.join(dir, 'blobs'), 0o733);
  assert.deepEqual(await helloWarnings(dir), ['data_dir_permissions'], '子目录别人写得进去');
  fs.chmodSync(path.join(dir, 'blobs'), 0o700);
  fs.chmodSync(dir, 0o700);
});
