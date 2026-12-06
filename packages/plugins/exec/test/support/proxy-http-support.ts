// 过滤代理 HTTP 测试的公用件：回环上的假 HTTP 上游，和对代理发绝对地址形式请求的客户端。
import http from 'node:http';
import net from 'node:net';
import { closeServer, listenOnLoopback, type Upstream } from './proxy-harness.js';

export interface SeenRequest { method: string; url: string; headers: http.IncomingHttpHeaders; body: string }

export interface HttpUpstream extends Upstream { readonly seen: SeenRequest[] }

/** 回环上的 HTTP 服务器：记下每个请求，按 respond 回话。 */
export async function startHttp(respond: (req: http.IncomingMessage, res: http.ServerResponse, body: string) => void): Promise<HttpUpstream> {
  const sockets = new Set<net.Socket>();
  const seen: SeenRequest[] = [];
  let count = 0;
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => { chunks.push(chunk); });
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body });
      respond(req, res, body);
    });
  });
  server.on('connection', (socket) => {
    count += 1;
    sockets.add(socket);
    socket.on('close', () => { sockets.delete(socket); });
  });
  const port = await listenOnLoopback(server);
  return { port, seen, connections: () => count, close: () => closeServer(server, sockets) };
}


export interface ViaProxyOptions { method?: string; headers?: Record<string, string>; body?: string | readonly string[] }
export interface ViaProxyResult { status: number; headers: http.IncomingHttpHeaders; body: string }

/** 对代理发绝对地址形式的请求（url 是完整的 http://主机:端口/路径）。 */
export function viaProxy(proxyPort: number, url: string, options: ViaProxyOptions = {}): Promise<ViaProxyResult> {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port: proxyPort, method: options.method ?? 'GET', path: url, headers: options.headers });
    request.once('response', (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => { chunks.push(chunk); });
      response.once('error', reject);
      response.on('end', () => { resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks).toString('utf8') }); });
      response.once('close', () => { if (!response.complete) reject(new Error('aborted: 回应没有收完连接就断了')); });
    });
    request.once('error', reject);
    const parts = options.body === undefined ? [] : typeof options.body === 'string' ? [options.body] : options.body;
    for (const part of parts) request.write(part);
    request.end();
  });
}

