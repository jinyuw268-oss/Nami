// Relaying section of filtering agent (06 Section 4.3): upstream, CONNECT The tunnel, the exact address.HTTP The transmission, and how to answer when you refuse.
// Upstream, all agents are connected by themselves using a given address (see below).net.connect Here you go.IP, no longer deciphers domain names or proxy servers set up in the system;
// HTTP Request to send it with the attached connection, no one to go.http.Agent♪ So in the environment ♪HTTP_PROXY, NODE_USE_ENV_PROXY Not in charge of it (first edition not supporting corporate agency, 06 Section 4.3).
import http from 'node:http';
import net from 'node:net';
import type { Duplex } from 'node:stream';
import type { ForwardTarget } from './target.js';

/** The failure code is not connected to upstream: Node Error code (%1)ECONNREFUSED Wait, the client's first off the record.ABORTED, there's no address to connect to.NOADDR. */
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
    // If you're in a relationship, you're going to destroy it.close Yeah, and it's not because nobody listens.error And let the process crash.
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

/** Check these addresses in order, the first one on the line. Every address has been handed over to the 05.*/
export async function dialFirst(addresses: readonly string[], port: number, gone: AbortSignal): Promise<DialResult> {
  let last: DialResult = { ok: false, code: 'NOADDR' };
  for (const address of addresses) {
    last = await dialOne(address, port, gone);
    if (last.ok || gone.aborted) return last;
  }
  return last;
}

/** CONNECT Tunnel: Two dockings, one wrong or closed, one off.*/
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

// ---- HTTP Forward -

const HOP_BY_HOP: ReadonlySet<string> = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade',
]);

/** Connection The head that's named is a jumper.*/
function namedByConnection(value: string | string[] | undefined): Set<string> {
  const text = Array.isArray(value) ? value.join(',') : (value ?? '');
  return new Set(text.split(',').map((token) => token.trim().toLowerCase()).filter((token) => token !== ''));
}

function requestHeaders(req: http.IncomingMessage, target: ForwardTarget): http.OutgoingHttpHeaders {
  const named = namedByConnection(req.headers.connection);
  const headers: http.OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined || named.has(name) || name === 'host' || name === 'expect') continue;
    // transfer-encoding Keep Only chunked This one.Node The request has been removed and the request has to be re-divided as it is; the other jump head is not.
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

/** Sending client requests with a connected upstream connection, turning back the response.onFailure And end this request.*/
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
    // Request not to send.Node Uncollected character type: good upstream connection not kept, error returned 500.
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

// - How do you answer when you refuse?

const REASONS: Readonly<Record<number, string>> = { 400: 'Bad Request', 403: 'Forbidden', 500: 'Internal Server Error', 501: 'Not Supported', 502: 'Bad Gateway' };

/** Directly reject and turn off the connection at the previous one (CONNECT I can't resolve the request.*/
export function refuseSocket(socket: Duplex, status: number, body: string): void {
  const text = `${body}\n`;
  socket.end(`HTTP/1.1 ${status} ${REASONS[status] ?? 'Error'}\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`);
}

/** - Yeah.HTTP Request denied; return to connect (possibly large, not read).*/
export function refuseResponse(res: http.ServerResponse, status: number, body: string): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  const text = `${body}\n`;
  res.writeHead(status, { connection: 'close', 'content-type': 'text/plain; charset=utf-8', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}
