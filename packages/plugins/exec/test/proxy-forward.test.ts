import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { codeOf, dialFirst, pipeTunnel, refuseResponse, refuseSocket } from '../src/proxy/forward.js';
import { must, waitFor } from './support/proxy-fakes.js';

// Section 4.3: Transferred parts - upstream (for given purposes only)IP, in order)CONNECT Tunnel, answer when you refuse.HTTP The entire request is transmitted to the proxy-http.test.ts.

interface Listening { server: net.Server; port: number; sockets: Set<net.Socket>; close(): Promise<void> }

async function listening(onConnection: (socket: net.Socket) => void, host = '127.0.0.1'): Promise<Listening> {
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => { sockets.delete(socket); });
    socket.on('error', () => { socket.destroy(); });
    onConnection(socket);
  });
  const port = await new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.listen({ host, port: 0 }, () => {
      const address = server.address();
      if (address === null || typeof address === 'string') reject(new Error('没有端口'));
      else resolve(address.port);
    });
  });
  return { server, port, sockets, close: () => new Promise((resolve) => { server.close(() => { resolve(); }); for (const socket of sockets) socket.destroy(); }) };
}

const never = new AbortController().signal;

test('[06-4.3] dialFirst：按顺序试，第一个连上的就用；前面连不上的不影响后面', async () => {
  const echo = await listening((socket) => { socket.pipe(socket); });
  try {
    const dialed = await dialFirst(['::1', '127.0.0.1'], echo.port, never);
    assert.equal(dialed.ok, true);
    if (dialed.ok) {
      assert.equal(dialed.socket.remoteAddress, '127.0.0.1');
      dialed.socket.destroy();
    }
  } finally {
    await echo.close();
  }
});

test('[06-4.3] dialFirst：全连不上给最后一个的错误码；没有地址给 NOADDR；客户端已经走了给 ABORTED，一个连接也不发起', async () => {
  const closed = await listening(() => undefined);
  const port = closed.port;
  await closed.close();
  assert.deepEqual(await dialFirst(['127.0.0.1'], port, never), { ok: false, code: 'ECONNREFUSED' });
  assert.deepEqual(await dialFirst([], port, never), { ok: false, code: 'NOADDR' });
  const seen = await listening(() => undefined);
  try {
    assert.deepEqual(await dialFirst(['127.0.0.1'], seen.port, AbortSignal.abort()), { ok: false, code: 'ABORTED' });
    assert.equal(seen.sockets.size, 0);
  } finally {
    await seen.close();
  }
});

test('[06-4.3] pipeTunnel：两头双向对接；一头关闭，另一头一并关掉', async () => {
  const echo = await listening((socket) => { socket.pipe(socket); });
  const tunnelEnds: { client?: net.Socket } = {};
  const front = await listening((client) => {
    tunnelEnds.client = client;
    const upstream = net.connect({ host: '127.0.0.1', port: echo.port });
    upstream.once('connect', () => { pipeTunnel(client, upstream); });
    upstream.on('error', () => { client.destroy(); });
  });
  try {
    const user = net.connect({ host: '127.0.0.1', port: front.port });
    const received: string[] = [];
    user.on('data', (chunk: Buffer) => { received.push(chunk.toString('utf8')); });
    user.on('error', () => undefined);
    await new Promise<void>((resolve) => { user.once('connect', () => { resolve(); }); });
    user.write('ping');
    await waitFor('回声回来', () => received.join('') === 'ping');
    await waitFor('上游收到连接', () => echo.sockets.size === 1);
    user.destroy();
    await waitFor('上游那头也关了', () => echo.sockets.size === 0);
    assert.equal(must(tunnelEnds.client, '隧道的客户端那头').destroyed, true);
  } finally {
    await front.close();
    await echo.close();
  }
});

test('[06-4.3] refuseSocket：在连接上回一个带正文的拒绝并关掉', async () => {
  const front = await listening((socket) => { refuseSocket(socket, 403, 'denied: nope'); });
  try {
    const reply = await new Promise<string>((resolve, reject) => {
      const client = net.connect({ host: '127.0.0.1', port: front.port });
      const chunks: Buffer[] = [];
      client.on('data', (chunk: Buffer) => { chunks.push(chunk); });
      client.once('close', () => { resolve(Buffer.concat(chunks).toString('utf8')); });
      client.once('error', reject);
    });
    assert.match(reply, /^HTTP\/1\.1 403 Forbidden\r\n/);
    assert.match(reply, /Connection: close\r\n/);
    assert.match(reply, /Content-Length: 13\r\n/);
    assert.ok(reply.endsWith('\r\n\r\ndenied: nope\n'));
  } finally {
    await front.close();
  }
});

test('[06-4.3] refuseResponse：对 HTTP 请求回拒绝并关连接；回应已经开始发了就直接断开', async () => {
  const server = http.createServer((req, res) => {
    if (req.url === '/late') {
      res.writeHead(200);
      res.write('partial');
      refuseResponse(res, 403, 'too late');
    } else {
      refuseResponse(res, 502, 'nope');
    }
  });
  await new Promise<void>((resolve) => { server.listen({ host: '127.0.0.1', port: 0 }, () => { resolve(); }); });
  const address = server.address();
  const port = address !== null && typeof address !== 'string' ? address.port : 0;
  try {
    const first = await new Promise<{ status: number; connection: string | undefined; body: string }>((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: '/' }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => { chunks.push(chunk); });
        res.on('end', () => { resolve({ status: res.statusCode ?? 0, connection: res.headers.connection, body: Buffer.concat(chunks).toString('utf8') }); });
      }).on('error', reject);
    });
    assert.deepEqual(first, { status: 502, connection: 'close', body: 'nope\n' });
    await assert.rejects(new Promise<void>((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: '/late' }, (res) => {
        res.on('data', () => undefined);
        res.once('error', reject);
        res.once('end', resolve);
        res.once('close', () => { if (!res.complete) reject(new Error('aborted')); });
      }).on('error', reject);
    }), /aborted|ECONNRESET|socket hang up/);
  } finally {
    await new Promise<void>((resolve) => { server.close(() => { resolve(); }); server.closeAllConnections(); });
  }
});

test('[06-4.3] codeOf：取 Node 错误的 code；没有 code 的取错误名', () => {
  assert.equal(codeOf(Object.assign(new Error('x'), { code: 'ECONNRESET' })), 'ECONNRESET');
  assert.equal(codeOf(new TypeError('x')), 'TypeError');
});
