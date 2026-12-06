// Fake machine interface for testing: node:http Run on the loop, press.protocol. The route schedule is assigned (matchRoute); by the evidence, login code, the command is set back at 08 minimum,
// Every route can be changed in the test.on It's...ApiClient The side of the contractual test "Fake HAB interface" is really that way.gateway.
// token, flow identifier is spelled while running (CR-14).
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { API_VERSION, encodeSseFrame, matchRoute, parseJson, sessionExchangeRequest, type StreamFrame } from '@product/protocol';

export interface Received {
  readonly name: string;
  readonly method: string;
  readonly path: string;
  readonly query: URLSearchParams;
  readonly params: Readonly<Record<string, string>>;
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly body: string;
}

export type Reply =
  | { readonly status: number; readonly json?: unknown; readonly text?: string; readonly bytes?: Uint8Array; readonly headers?: Readonly<Record<string, string>> }
  | { readonly drop: true }      // Cut the connection, no response.
  | { readonly hang: true }      // Never responded until the server was shut down.
  | { readonly stream: true };   // Write SSE♪ Response head, then tested ♪FakeStream Writing Frames

export type Handler = (request: Received) => Reply | Promise<Reply>;

export class FakeStream {
  readonly request: Received;
  readonly streamId: string;
  readonly closed: Promise<void>;
  readonly #res: ServerResponse;

  constructor(request: Received, res: ServerResponse, streamId: string) {
    this.request = request;
    this.streamId = streamId;
    this.#res = res;
    this.closed = new Promise((resolve) => {
      res.on('close', () => resolve());
    });
  }

  send(...frames: StreamFrame[]): void {
    this.#res.write(frames.map(encodeSseFrame).join(''));
  }

  write(text: string): void {
    this.#res.write(text);
  }

  end(): void {
    this.#res.end();
  }

  destroy(): void {
    this.#res.destroy();
  }
}

function concat(chunks: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Uint8Array[] = [];
    req.on('data', (chunk) => {
      chunks.push(chunk);
    });
    req.on('end', () => resolve(new TextDecoder().decode(concat(chunks))));
  });
}

function json(status: number, body: unknown, headers: Readonly<Record<string, string>> = {}): Reply {
  return { status, json: body, headers };
}

export const ok = (body: unknown, headers?: Readonly<Record<string, string>>): Reply => json(200, body, headers);
export const fail = (status: number, code: string, details?: Record<string, unknown>, headers?: Readonly<Record<string, string>>): Reply =>
  json(status, { error: { code, message: `假本机接口回 ${code}`, retryable: false, ...(details === undefined ? {} : { details }) } }, headers);

export class FakeLocalApi {
  readonly received: Received[] = [];
  readonly tokens = new Set<string>();
  readonly loginCodes = new Set<string>();
  url = '';
  #minted = 0;
  #waiters: { name: string; resolve: (request: Received) => void }[] = [];
  #streamWaiters: ((stream: FakeStream) => void)[] = [];
  readonly #handlers = new Map<string, Handler>();
  readonly #streams: FakeStream[] = [];
  readonly #commands = new Map<string, Readonly<Record<string, unknown>>>();
  // void: Error is a fault in the false machine interface, making it an unprocessed rejection, and the whole test failed.
  readonly #server = createServer((req, res) => void this.#serve(req, res));

  static readonly #open = new Set<FakeLocalApi>();

  /** It's the test that was abandoned when the time was out.finally No running, the server that's kept keeps the test process going; it's closed at the end of the file (in a single way).harness- I'm not a cop.*/
  static async closeAll(): Promise<void> {
    await Promise.all([...FakeLocalApi.#open].map((api) => api.close()));
  }

  static async start(): Promise<FakeLocalApi> {
    const api = new FakeLocalApi();
    FakeLocalApi.#open.add(api);
    await new Promise<void>((resolve) => {
      api.#server.listen(0, '127.0.0.1', resolve);
    });
    const address = api.#server.address();
    if (address === null || typeof address === 'string') throw new Error('假本机接口没拿到端口');
    api.url = `http://127.0.0.1:${address.port}`;
    return api;
  }

  /** Spelling a token or one-time code in one format (prefixed 43)base64url Characters), every time different.*/
  mint(prefix: 'ses' | 'dvt' | 'lgc'): string {
    this.#minted += 1;
    return `${prefix}_${String(this.#minted).padStart(43, 'T')}`;
  }

  /** Change a route; check the old one.*/
  on(name: string, handler: Handler): void {
    this.#handlers.set(name, handler);
  }

  /** From now on, this route is the next request received.*/
  next(name: string): Promise<Received> {
    return new Promise((resolve) => {
      this.#waiters.push({ name, resolve });
    });
  }

  nextStream(): Promise<FakeStream> {
    return new Promise((resolve) => {
      this.#streamWaiters.push(resolve);
    });
  }

  count(name: string): number {
    return this.received.filter((request) => request.name === name).length;
  }

  async close(): Promise<void> {
    if (!FakeLocalApi.#open.delete(this)) return;
    for (const stream of this.#streams) stream.destroy();
    this.#server.closeAllConnections();
    await new Promise<void>((resolve) => {
      this.#server.close(() => resolve());
    });
  }

  async #serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readBody(req);
    const url = new URL(req.url ?? '/', 'http://fake.invalid');
    const method = req.method ?? 'GET';
    const match = matchRoute(method, url.pathname);
    const headers: Record<string, string | undefined> = {};
    for (const [key, value] of Object.entries(req.headers)) headers[key] = Array.isArray(value) ? value.join(', ') : value;
    const bearer = headers['authorization']?.match(/^Bearer (.+)$/)?.[1];
    const authorized = bearer !== undefined && this.tokens.has(bearer);
    const unauthenticated = fail(401, 'unauthenticated', { reason: bearer === undefined ? 'missing' : 'invalid' }, { 'WWW-Authenticate': 'Bearer' });
    if (match.kind !== 'found') {
      // 08 Section 1.1 Step 5: Unregistered path, no valid document to return 401 and no return to 404.
      this.#send(res, !authorized ? unauthenticated : match.kind === 'not_found' ? fail(404, 'not_found') : fail(405, 'method_not_allowed'));
      return;
    }
    const request: Received = { name: match.route.name, method, path: url.pathname, query: url.searchParams, params: match.params, headers, body };
    this.received.push(request);
    for (const waiter of this.#waiters.filter((candidate) => candidate.name === request.name)) waiter.resolve(request);
    this.#waiters = this.#waiters.filter((candidate) => candidate.name !== request.name);
    if (match.route.permission !== 'public' && !authorized) {
      this.#send(res, unauthenticated);
      return;
    }
    const handler = this.#handlers.get(request.name);
    const reply = handler === undefined ? this.#default(request, match.route.kind) : await handler(request);
    this.#send(res, reply, request);
  }

  #default(request: Received, kind: string): Reply {
    switch (request.name) {
      case 'session.exchange': {
        const parsed = parseJson(request.body, sessionExchangeRequest);
        if (!parsed.ok || !this.loginCodes.delete(parsed.value.loginCode)) return fail(401, 'invalid_login_code');
        const token = this.mint('ses');
        this.tokens.add(token);
        return ok({ sessionId: 'ssn_01ARYZ6S41TSV4RRFFQ69G5FAV', token, holder: 'window', apiVersion: API_VERSION });
      }
      case 'whoami':
        return ok({ scope: 'desktop', sessionId: 'ssn_01ARYZ6S41TSV4RRFFQ69G5FAV', holder: 'window', listener: 'loopback', serverTime: 1, apiVersion: API_VERSION });
      case 'stream.open':
        return { stream: true };
      default:
        return kind === 'command' ? this.#command(request) : fail(404, 'not_found');
    }
  }

  // 08 The smallest part of Section 7.2: the same key replays the first response and the label replayed.
  #command(request: Received): Reply {
    const key = request.headers['idempotency-key'];
    if (key === undefined) return fail(400, 'idempotency_key_required');
    const first = this.#commands.get(key);
    if (first !== undefined) return ok({ ...first, replayed: true });
    const result = { commandId: key, status: 'applied', seq: this.received.length };
    this.#commands.set(key, result);
    return ok(result);
  }

  #send(res: ServerResponse, reply: Reply, request?: Received): void {
    if ('drop' in reply) {
      res.destroy();
    } else if ('stream' in reply) {
      if (request === undefined) throw new Error('推送流要有请求');
      const streamId = `stm_${String(this.#streams.length + 1).padStart(26, '0')}`;
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Stream-Id': streamId });
      res.flushHeaders();
      const stream = new FakeStream(request, res, streamId);
      this.#streams.push(stream);
      const waiters = this.#streamWaiters;
      this.#streamWaiters = [];
      for (const waiter of waiters) waiter(stream);
    } else if (!('hang' in reply)) {
      const contentType = reply.bytes !== undefined ? 'application/octet-stream' : reply.json !== undefined ? 'application/json' : 'text/plain';
      res.writeHead(reply.status, { 'Content-Type': contentType, ...reply.headers });
      res.end(reply.bytes ?? (reply.json !== undefined ? JSON.stringify(reply.json) : reply.text ?? ''));
    }
  }
}
