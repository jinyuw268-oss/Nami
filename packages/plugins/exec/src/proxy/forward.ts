// 过滤代理的转发部分（06 第 4.3 节）：连上游、CONNECT 的隧道、绝对地址形式的明文 HTTP 的转发，以及拒绝时怎么回话。
// 上游一律由代理自己用已经判过的地址去连（net.connect 给的是 IP，不再解析域名，也不经系统里设置的代理服务器）；
// HTTP 请求用连好的那条连接发出去，不走任何 http.Agent，所以环境里的 HTTP_PROXY、NODE_USE_ENV_PROXY 管不到它（首版不支持企业代理，06 第 4.3 节）。
import http from 'node:http';
import net from 'node:net';
import type { Duplex } from 'node:stream';
import type { ForwardTarget } from './target.js';

/** 连不上上游时的失败代码：Node 的错误码（ECONNREFUSED 等），客户端先断开记 ABORTED，没有可连的地址记 NOADDR。 */
export type DialResult = { ok: true; socket: net.Socket } | { ok: false; code: string };

export function codeOf(error: Error): string {
  const code: unknown = Reflect.get(error, 'code');
  return typeof code === 'string' ? code : error.name;
}

function dialOne(address: string, port: number, gone: AbortSignal): Promise<DialResult> {
  return new Promise((resolve) => {
    if (gone.aborted) {
      resolve({ ok: false, code: 'ABORTED' });
      return;
    }
    const socket = net.connect({ host: address, port, allowHalfOpen: true });
    let connected = false;
    const onAbort = (): void => {
      socket.destroy();
      resolve({ ok: false, code: 'ABORTED' });
    };
    gone.addEventListener('abort', onAbort, { once: true });
    // 连上以后出错就直接销毁：后面拿它转发的那一段会从 close 知道，也不会因为没人听 error 而让进程崩。
    socket.on('error', (error) => {
      socket.destroy();
      if (!connected) {
        gone.removeEventListener('abort', onAbort);
        resolve({ ok: false, code: codeOf(error) });
      }
    });
    socket.once('connect', () => {
      connected = true;
      gone.removeEventListener('abort', onAbort);
      socket.setNoDelay(true);
      resolve({ ok: true, socket });
    });
  });
}

/** 按顺序试这些地址，第一个连上的就用。每个地址都是调用方已经交给 05 判过的。 */
export async function dialFirst(addresses: readonly string[], port: number, gone: AbortSignal): Promise<DialResult> {
  let last: DialResult = { ok: false, code: 'NOADDR' };
  for (const address of addresses) {
    last = await dialOne(address, port, gone);
    if (last.ok || gone.aborted) return last;
  }
  return last;
}

/** CONNECT 的隧道：两头对接，任何一头出错或关闭，另一头一并关掉。 */
export function pipeTunnel(client: net.Socket, upstream: net.Socket): void {
  const close = (): void => {
    client.destroy();
    upstream.destroy();
  };
  client.on('error', close);
  upstream.on('error', close);
  client.once('close', close);
  upstream.once('close', close);
  client.pipe(upstream);
  upstream.pipe(client);
}

// ---- HTTP 转发 ----

const HOP_BY_HOP: ReadonlySet<string> = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade',
]);

/** Connection 头里点了名的头也是逐跳的。 */
function namedByConnection(value: string | string[] | undefined): Set<string> {
  const text = Array.isArray(value) ? value.join(',') : (value ?? '');
  return new Set(text.split(',').map((token) => token.trim().toLowerCase()).filter((token) => token !== ''));
}

function requestHeaders(req: http.IncomingMessage, target: ForwardTarget): http.OutgoingHttpHeaders {
  const named = namedByConnection(req.headers.connection);
  const headers: http.OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined || named.has(name) || name === 'host' || name === 'expect') continue;
    // transfer-encoding 只保留 chunked 这一种（Node 已经把请求体拆开，转出去要照原样重新分块）；别的逐跳头不转。
    if (HOP_BY_HOP.has(name) && !(name === 'transfer-encoding' && value === 'chunked')) continue;
    headers[name] = value;
  }
  headers['host'] = target.hostHeader;
  headers['connection'] = 'close';
  return headers;
}

function responseHeaders(res: http.IncomingMessage): http.OutgoingHttpHeaders {
  const named = namedByConnection(res.headers.connection);
  const headers: http.OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(res.headers)) {
    if (value === undefined || named.has(name) || HOP_BY_HOP.has(name)) continue;
    headers[name] = value;
  }
  return headers;
}

/** 把客户端的请求用连好的上游连接发出去，把回应转回来。失败（对方出错、半路断开）回调 onFailure 并结束这次请求。 */
export function relayHttp(
  req: http.IncomingMessage, res: http.ServerResponse, upstream: net.Socket, target: ForwardTarget, onFailure: (code: string) => void,
): void {
  let request: http.ClientRequest;
  try {
    request = http.request({
      createConnection: () => upstream,
      method: req.method,
      path: target.path,
      headers: requestHeaders(req, target),
      setHost: false,
    });
  } catch (error) {
    // 请求发不出去（头里有 Node 不收的字符一类）：连好的上游连接不留着，错误交给调用方回 500。
    upstream.destroy();
    throw error;
  }
  request.on('response', (reply) => {
    res.writeHead(reply.statusCode ?? 502, reply.statusMessage, responseHeaders(reply));
    reply.on('error', (error) => {
      onFailure(codeOf(error));
      res.destroy();
    });
    reply.pipe(res);
  });
  request.on('error', (error) => {
    onFailure(codeOf(error));
    if (res.headersSent) res.destroy();
    else refuseResponse(res, 502, 'upstream failed');
  });
  req.on('error', (error) => {
    onFailure(codeOf(error));
    request.destroy();
  });
  res.once('close', () => {
    if (!res.writableFinished) request.destroy();
  });
  req.pipe(request);
}

// ---- 拒绝时怎么回话 ----

const REASONS: Readonly<Record<number, string>> = { 400: 'Bad Request', 403: 'Forbidden', 500: 'Internal Server Error', 501: 'Not Supported', 502: 'Bad Gateway' };

/** 直接在连接上回一个拒绝并关掉（CONNECT、解析不了的请求）。 */
export function refuseSocket(socket: Duplex, status: number, body: string): void {
  const text = `${body}\n`;
  socket.end(`HTTP/1.1 ${status} ${REASONS[status] ?? 'Error'}\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`);
}

/** 对一个 HTTP 请求回拒绝；回完关连接（请求体可能很大，不去读它）。 */
export function refuseResponse(res: http.ServerResponse, status: number, body: string): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  const text = `${body}\n`;
  res.writeHead(status, { connection: 'close', 'content-type': 'text/plain; charset=utf-8', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}
