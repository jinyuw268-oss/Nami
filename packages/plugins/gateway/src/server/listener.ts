// 回环监听器（08 第 1 节、1.1 第 1 步）：node:http 只绑 127.0.0.1，没有参数能改成别的地址；对端不是回环地址就直接断开、不回应。
// 读请求体先按最大的上限拦一道（每条路由自己的上限 decode 再拦），交给 Dispatcher；推送流交给 StreamHub，长轮询交给 PollHub。
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { Clock, ConnContext, Logger } from '@product/contracts';
import type { DesktopAuth } from '../auth/desktop.js';
import { ATTACHMENT_LIMITS } from '../http/attachment-upload.js';
import { BODY_LIMITS } from '../http/decode.js';
import { bearerOf, type Dispatcher, type Outcome, type RequestSeen } from '../http/dispatch.js';
import { failure, type ApiResponse } from '../http/respond.js';
import type { StreamHub } from '../stream/hub.js';
import type { PollHub } from '../stream/poll.js';
import type { AccessLog } from './access-log.js';
import type { FrameWriter } from '../stream/event-stream.js';

export interface LoopbackDeps {
  readonly dispatcher: Dispatcher;
  readonly streams: StreamHub;
  readonly polls: PollHub;
  readonly access: AccessLog;
  readonly auth: DesktopAuth;
  readonly clock: Clock;
  readonly log: Logger;
  /** 缺省由系统分配空闲端口。 */
  readonly port?: number;
  errorId(): string;
}

export interface Listening {
  readonly port: number;
  /** 不再接新连接，推送流全关；graceMs 之后还没完的请求连同连接一起断开。 */
  close(graceMs: number): Promise<void>;
}

const BIND_ADDRESS = '127.0.0.1';
const LOOPBACK_PEERS = new Set(['127.0.0.1', '::ffff:127.0.0.1', '::1']);
const MAX_BODY_BYTES = Math.max(...Object.values(BODY_LIMITS));
const DRAIN_LIMIT_BYTES = 4 * MAX_BODY_BYTES;   // 超过上限的请求体读到这么多还没完就断开，不再陪着读
const JSON_TYPE = 'application/json; charset=utf-8';

export async function listenLoopback(deps: LoopbackDeps): Promise<Listening> {
  const server = createServer((req, res) => {
    // void：serve 自己兜住所有失败并回 500，这里没有要等的结果。
    void serve(deps, req, res);
  });
  server.on('connection', (socket) => {
    if (!LOOPBACK_PEERS.has(socket.remoteAddress ?? '')) socket.destroy();
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(deps.port ?? 0, BIND_ADDRESS, () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('回环监听器没有拿到端口');
  const closed = new Promise<void>((resolve) => {
    server.once('close', () => resolve());
  });
  return {
    port: address.port,
    close: async (graceMs) => {
      deps.streams.stopAll();
      deps.polls.stopAll();
      server.close();
      server.closeIdleConnections();
      if (graceMs > 0) await graceOver(deps.clock, graceMs, closed);
      server.closeAllConnections();
      await closed;
    },
  };
}

async function graceOver(clock: Clock, graceMs: number, closed: Promise<void>): Promise<void> {
  const stop = new AbortController();
  const waited = clock.sleep(graceMs, stop.signal).then(undefined, (error: unknown) => {
    // 预期失败：连接先走完了，等待被取消。其余重新抛出。
    if (!stop.signal.aborted) throw error;
  });
  await Promise.race([closed.then(() => stop.abort()), waited]);
}

async function serve(deps: LoopbackDeps, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const started = deps.clock.now();
  const seen: RequestSeen = {};
  const conn = connOf(req);
  let sent: ApiResponse | undefined;
  try {
    const uploading = req.method === 'POST' && (req.url ?? '').split('?')[0] === '/api/v1/attachments';
    const body = await readBody(req, uploading ? ATTACHMENT_LIMITS.maxFileBytes : MAX_BODY_BYTES, uploading);
    if (body === 'too_large') {
      sent = failure('payload_too_large', '请求体太大');
      return write(res, sent);
    }
    const headers = lowerHeaders(req);
    const outcome = await deps.dispatcher.handle({ method: req.method ?? 'GET', url: req.url ?? '/', headers, conn, ...(body.length === 0 ? {} : { body }) }, seen);
    if (outcome.kind === 'response') {
      sent = outcome.response;
      return write(res, sent);
    }
    sent = await stream(deps, outcome, conn, headers, res);
  } catch (error) {
    const errorId = deps.errorId();
    deps.log.error('处理请求时出错', { errorId, error: error instanceof Error ? error.message : String(error) });
    sent = failure('internal', '本机服务出错了', { errorId });
    if (!res.headersSent) write(res, sent);
    else res.destroy();
  } finally {
    const error = errorOf(sent);
    deps.access.record({
      listener: conn.listener, method: req.method ?? 'GET', path: pathOf(req.url), status: sent?.status ?? res.statusCode, ms: deps.clock.now() - started, addr: conn.remoteAddr,
      ...(seen.route === undefined ? {} : { route: seen.route }), ...(seen.principal === undefined ? {} : { principal: seen.principal }),
      ...(error.code === undefined ? {} : { code: error.code }), ...(error.reason === undefined ? {} : { reason: error.reason }),
    });
  }
}

function connOf(req: IncomingMessage): ConnContext {
  const origin = req.headers.origin;
  return {
    listener: 'loopback', remoteAddr: req.socket.remoteAddress ?? '', localAddr: req.socket.localAddress ?? '', host: req.headers.host ?? '',
    ...(origin === undefined ? {} : { origin }),
  };
}

function pathOf(url: string | undefined): string {
  const raw = url ?? '/';
  const at = raw.indexOf('?');
  return at === -1 ? raw : raw.slice(0, at);
}

/** 错误响应体里的码和 details.reason（2.3 的形状）。 */
function errorOf(response: ApiResponse | undefined): { code?: string; reason?: string } {
  const body = response?.body;
  const error = body !== null && typeof body === 'object' && !Array.isArray(body) ? body['error'] : undefined;
  if (error === null || typeof error !== 'object' || Array.isArray(error) || error === undefined) return {};
  const code = error['code'];
  const details = error['details'];
  const reason = details !== null && typeof details === 'object' && !Array.isArray(details) && details !== undefined ? details['reason'] : undefined;
  return { ...(typeof code === 'string' ? { code } : {}), ...(typeof reason === 'string' ? { reason } : {}) };
}

/** 回应是普通响应时交出它（访问日志用）；SSE 开成了就没有。 */
async function stream(deps: LoopbackDeps, outcome: Extract<Outcome, { kind: 'stream' }>, conn: ConnContext, headers: Readonly<Record<string, string | undefined>>, res: ServerResponse): Promise<ApiResponse | undefined> {
  if (outcome.route.name === 'stream.poll') {
    const streamId = headers['x-stream-id'];
    const polled = await deps.polls.poll({
      principal: outcome.principal, conn, query: outcome.query,
      ...(streamId === undefined ? {} : { streamId }), ...(outcome.lastEventId === undefined ? {} : { lastEventId: outcome.lastEventId }),
    });
    write(res, polled);
    return polled;
  }
  // TODO(P1-23-3)：stream.live 的临时帧还没接上（08 第 8.3 节第 5 步）。
  const bearer = bearerOf(headers['authorization']);
  const opened = deps.streams.open({
    principal: outcome.principal, conn, query: outcome.query, recheck: () => !('fail' in deps.auth.authenticate(bearer, conn)),
    ...(outcome.lastEventId === undefined ? {} : { lastEventId: outcome.lastEventId }),
  });
  if (!('start' in opened)) {
    write(res, opened);
    return opened;
  }
  if (res.destroyed) {
    opened.cancel();
    return undefined;
  }
  res.writeHead(200, opened.headers);
  res.flushHeaders();
  const writer: FrameWriter = {
    write: (text) => res.write(text),
    onDrain: (fn) => res.on('drain', fn),
    onClose: (fn) => res.on('close', fn),
    end: () => res.end(),
  };
  await opened.start(writer);
  return undefined;
}

function readBody(req: IncomingMessage, limit: number, stopEarly: boolean): Promise<Uint8Array | 'too_large'> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    const finish = (value: Uint8Array | 'too_large'): void => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (stopEarly && size > limit) {
        finish('too_large');
        req.destroy();
        return;
      }
      if (size > DRAIN_LIMIT_BYTES) req.socket.destroy();
      else if (size <= limit) chunks.push(chunk);
    });
    req.on('end', () => finish(size > limit ? 'too_large' : new Uint8Array(Buffer.concat(chunks))));
    req.on('error', (error) => {
      if (settled) return;
      reject(error);
    });
  });
}

function lowerHeaders(req: IncomingMessage): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(req.headers)) out[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value;
  return out;
}

function write(res: ServerResponse, response: ApiResponse): void {
  if (response.bytes !== undefined) {
    res.writeHead(response.status, response.headers).end(res.req.method === 'HEAD' ? undefined : response.bytes);
    return;
  }
  if (response.text !== undefined) {
    res.writeHead(response.status, { 'Content-Type': JSON_TYPE, ...response.headers }).end(response.text);
    return;
  }
  if (response.body === undefined) {
    res.writeHead(response.status, response.headers).end();
    return;
  }
  res.writeHead(response.status, { 'Content-Type': JSON_TYPE, ...response.headers }).end(JSON.stringify(response.body));
}
