import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { harness, rawExchange, resolverOf } from './support/proxy-harness.js';
import { waitFor } from './support/proxy-fakes.js';
import { startHttp, viaProxy } from './support/proxy-http-support.js';

// Section 4.3: Express in absolute address form HTTP* Reproduced as received, in the language of submission only.CONNECT Same set, when forwarded Host Head rewrite by target, and don't turn.

const SITE = 'files.test';
const resolve = resolverOf({ [SITE]: ['127.0.0.1'] });
const json = (res: http.ServerResponse, status = 200, extra: Record<string, string> = {}): void => {
  res.writeHead(status, { 'content-type': 'text/plain', ...extra });
  res.end('upstream says hi');
};

test('[06-4.3] HTTP 放行：请求原样转给上游（方法、路径与查询、请求头），回应原样转回（状态、头、正文）；Host 按目标重写', async () => {
  const upstream = await startHttp((_req, res) => { json(res, 201, { 'x-reply': 'yes' }); });
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'allow';
    const run = h.begin();
    const reply = await viaProxy(h.port, `http://${SITE}:${upstream.port}/a/b?x=1&y=%41`, { headers: { 'x-custom': 'keep-me', host: 'liar.example' } });
    assert.equal(reply.status, 201);
    assert.equal(reply.headers['x-reply'], 'yes');
    assert.equal(reply.body, 'upstream says hi');
    const [seen] = upstream.seen;
    assert.equal(seen?.method, 'GET');
    assert.equal(seen?.url, '/a/b?x=1&y=%41');
    assert.equal(seen?.headers['x-custom'], 'keep-me');
    assert.equal(seen?.headers['host'], `${SITE}:${upstream.port}`, 'Host 头用请求目标里的主机，不用客户端写的');
    assert.deepEqual(h.policy.queries.map((query) => [query.scheme, query.host, query.port, query.resolved, query.channel]), [['http', SITE, upstream.port, '127.0.0.1', 'proxy']]);
    assert.deepEqual(run.hosts(), [SITE]);
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] HTTP 转发：带请求体的 POST（有长度的、分块的）完整到达上游；HEAD 的回应不带正文', async () => {
  const upstream = await startHttp((req, res, body) => {
    res.writeHead(200, { 'content-type': 'text/plain', 'x-method': req.method ?? '', 'x-length': String(Buffer.byteLength(body)) });
    res.end(req.method === 'HEAD' ? undefined : `got ${body}`);
  });
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'allow';
    h.begin();
    const base = `http://${SITE}:${upstream.port}`;
    const sized = await viaProxy(h.port, `${base}/size`, { method: 'POST', headers: { 'content-length': '11' }, body: 'hello world' });
    assert.equal(sized.body, 'got hello world');
    const chunked = await viaProxy(h.port, `${base}/chunked`, { method: 'POST', body: ['one,', 'two,', 'three'] });
    assert.equal(chunked.body, 'got one,two,three');
    const head = await viaProxy(h.port, `${base}/head`, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(head.body, '');
    assert.equal(head.headers['x-method'], 'HEAD');
    assert.deepEqual(upstream.seen.map((seen) => [seen.method, seen.body]), [['POST', 'hello world'], ['POST', 'one,two,three'], ['HEAD', '']]);
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] HTTP 转发：逐跳的头不转（Connection 及它点名的头、Proxy-Authorization、Proxy-Connection、Keep-Alive、Upgrade），上游那条连接用完即关', async () => {
  const upstream = await startHttp((_req, res) => { json(res, 200, { connection: 'x-upstream-private', 'x-upstream-private': 'secret', 'keep-alive': 'timeout=5', 'x-public': 'ok' }); });
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'allow';
    h.begin();
    const reply = await viaProxy(h.port, `http://${SITE}:${upstream.port}/`, {
      headers: { connection: 'x-private-note, keep-alive', 'x-private-note': 'for the proxy only', 'proxy-authorization': 'Basic Zm9vOmJhcg==', 'proxy-connection': 'keep-alive', 'keep-alive': 'timeout=1', 'x-keep': 'yes' },
    });
    assert.equal(reply.status, 200);
    const [seen] = upstream.seen;
    for (const name of ['x-private-note', 'proxy-authorization', 'proxy-connection', 'keep-alive', 'upgrade']) assert.equal(seen?.headers[name], undefined, name);
    assert.equal(seen?.headers['x-keep'], 'yes');
    assert.equal(seen?.headers['connection'], 'close');
    assert.equal(reply.headers['x-upstream-private'], undefined, '回应里 Connection 点名的头也不转回去');
    assert.equal(reply.headers['x-public'], 'ok');
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] HTTP 转发：大一点的回应整份流回来（不在代理里整个缓存或截断）', async () => {
  const payload = 'x'.repeat(3 * 1024 * 1024);
  const upstream = await startHttp((_req, res) => { res.writeHead(200, { 'content-length': String(payload.length) }); res.end(payload); });
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'allow';
    h.begin();
    const reply = await viaProxy(h.port, `http://${SITE}:${upstream.port}/big`);
    assert.equal(reply.body.length, payload.length);
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] HTTP 拒绝：回 403，上游一次也没连，写 sandbox.denied；请求体不读', async () => {
  const upstream = await startHttp((_req, res) => { json(res); });
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'deny';
    const run = h.begin();
    const reply = await viaProxy(h.port, `http://${SITE}:${upstream.port}/secret`, { method: 'POST', body: 'payload' });
    assert.equal(reply.status, 403);
    assert.match(reply.body, /denied/);
    assert.equal(upstream.connections(), 0);
    const [event] = await h.events('sandbox.denied');
    assert.equal(event?.corr, run.run.toolCallId);
    assert.equal((event?.data as { target?: string } | undefined)?.target, `${SITE}:${upstream.port}`);
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] 不是绝对地址形式的 http 一律 400：origin 形式、https://、别的协议；Upgrade 回 501；都不问 05', async () => {
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'allow';
    h.begin();
    assert.match(await rawExchange(h.port, `GET /plain HTTP/1.1\r\nHost: ${SITE}\r\nConnection: close\r\n\r\n`), /^HTTP\/1\.1 400 /);
    assert.match(await rawExchange(h.port, `GET https://${SITE}/ HTTP/1.1\r\nHost: ${SITE}\r\nConnection: close\r\n\r\n`), /^HTTP\/1\.1 400 /);
    assert.match(await rawExchange(h.port, `GET ftp://${SITE}/ HTTP/1.1\r\nHost: ${SITE}\r\nConnection: close\r\n\r\n`), /^HTTP\/1\.1 400 /);
    assert.match(await rawExchange(h.port, `GET http://${SITE}/ HTTP/1.1\r\nHost: ${SITE}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`), /^HTTP\/1\.1 501 /);
    assert.deepEqual(h.policy.queries, []);
  } finally {
    await h.close();
  }
});

test('[06-4.3] 上游连不上：502；上游中途断开：客户端这边的连接也断开（不留半截的回应）', async () => {
  const dead = await startHttp((_req, res) => { json(res); });
  const deadPort = dead.port;
  await dead.close();
  const cutting = await new Promise<{ port: number; close(): Promise<void> }>((resolveServer) => {
    const server = net.createServer((socket) => {
      socket.once('data', () => { socket.write('HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\nshort'); setImmediate(() => { socket.destroy(); }); });
      socket.on('error', () => { socket.destroy(); });
    });
    server.listen({ host: '127.0.0.1', port: 0 }, () => {
      const address = server.address();
      resolveServer({ port: address !== null && typeof address !== 'string' ? address.port : 0, close: () => new Promise((done) => { server.close(() => { done(); }); }) });
    });
  });
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'allow';
    h.begin();
    assert.equal((await viaProxy(h.port, `http://${SITE}:${deadPort}/`)).status, 502);
    await assert.rejects(viaProxy(h.port, `http://${SITE}:${cutting.port}/`), /aborted|socket hang up|ECONNRESET/);
  } finally {
    await h.close();
    await cutting.close();
  }
});

test('[06-4.3] 客户端在等回应的时候走了：对上游的请求随之取消（上游那条连接被关掉）', async () => {
  let reached: (() => void) | undefined;
  const arrived = new Promise<void>((resolveArrived) => { reached = resolveArrived; });
  const upstream = await startHttp((req) => { req.socket.once('close', () => { reached?.(); }); });
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'allow';
    h.begin();
    const request = http.request({ host: '127.0.0.1', port: h.port, method: 'GET', path: `http://${SITE}:${upstream.port}/slow` });
    request.once('error', () => undefined);
    request.end();
    await waitFor('上游收到请求', () => upstream.seen.length === 1);
    request.destroy();
    await arrived;
    assert.equal(upstream.seen.length, 1);
  } finally {
    await h.close();
    await upstream.close();
  }
});
