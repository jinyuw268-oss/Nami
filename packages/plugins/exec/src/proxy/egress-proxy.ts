// Filtering Proxy EgressProxy (06 Section 4.3): The only exit from the sandbox is the order to be connected.HTTP CONNECT and the express form of absolute address HTTP,
// Not supported SOCKS No decryption HTTPS, only the host name and port. One connection in:
//   1. Ask for injections identify: when the connection was running (how to be defined by assembly; no one can be recognized as rejecting);
//   2. Handing over Admitter (admission.ts: Parsing, asking 05 decideSite, release / reject / hang up;
//   Release: only the address that was awarded, CONNECT The tunnel is in the air.HTTP Request to turn out, respond back; deny: back to the corresponding status code.
import http from 'node:http';
import net from 'node:net';
import type { Duplex } from 'node:stream';
import type { Logger } from '@product/contracts';
import { canonicalAddress } from './address.js';
import { Admitter, type Refusal } from './admission.js';
import { DenialLog, describeError } from './events.js';
import { codeOf, dialFirst, pipeTunnel, refuseResponse, refuseSocket, relayHttp } from './forward.js';
import { HoldTable, type HeldInfo } from './hold.js';
import { parseConnectTarget, parseForwardTarget } from './target.js';
import type { ConnectionOrigin, EgressProxyDeps, ProxyOwner } from './types.js';

const LOOPBACK_HOST = '127.0.0.1';
const DEFAULT_MAX_CONNECTIONS = 256;

const REFUSALS: Readonly<Record<Refusal, { status: number; body: string }>> = {
  denied: { status: 403, body: 'denied: this connection is not allowed by the network filter' },
  declined: { status: 403, body: 'denied: the connection was declined' },
  abandoned: { status: 403, body: 'denied: the request was withdrawn' },
  no_run: { status: 403, body: 'denied: no command is running to ask about this connection' },
  unknown: { status: 403, body: 'denied: unknown client' },
  dns: { status: 502, body: 'bad gateway: could not resolve the host' },
  bad_request: { status: 400, body: 'bad request: only CONNECT host:port and absolute-form http requests are supported' },
  unsupported: { status: 501, body: 'unsupported: protocol upgrade is not supported' },
  unreachable: { status: 502, body: 'bad gateway: could not connect to the host' },
  internal: { status: 500, body: 'internal error in the network filter' },
};

interface Listener { readonly server: http.Server; readonly sockets: Set<net.Socket> }

export class EgressProxy {
  readonly #deps: EgressProxyDeps;
  readonly #log: Logger;
  readonly #holds: HoldTable;
  readonly #admitter: Admitter;
  readonly #listeners = new Map<number, Listener>();
  readonly #background = new Set<Promise<void>>();
  #closed = false;

  constructor(deps: EgressProxyDeps) {
    this.#deps = deps;
    this.#log = deps.log;
    const denials = new DenialLog({ ids: deps.ids, journal: deps.journal, log: deps.log });
    this.#holds = new HoldTable({ denials, policy: deps.policy, log: deps.log, spawn: (task) => { this.#spawn(task); } });
    this.#admitter = new Admitter({ deps, denials, holds: this.#holds });
  }

  /** Open another listening port at the loop address, which is assigned by the system and returns the port number. Only listens 127.0.0.1 do not listen to the local area network.*/
  async listen(): Promise<number> {
    if (this.#closed) throw new Error('过滤代理已经关闭，不能再开监听端口');
    const sockets = new Set<net.Socket>();
    const server = http.createServer({ requestTimeout: 0 });
    server.maxConnections = this.#deps.maxConnectionsPerPort ?? DEFAULT_MAX_CONNECTIONS;
    server.on('connection', (socket) => {
      sockets.add(socket);
      socket.on('close', () => { sockets.delete(socket); });
      socket.on('error', (error) => { this.#log.debug('过滤代理的一条客户端连接出错', { code: codeOf(error) }); });
    });
    server.on('request', (req, res) => { this.#spawn(this.#onRequest(req, res)); });
    server.on('connect', (req, socket, head) => { this.#spawn(this.#onConnect(req, socket, head)); });
    server.on('upgrade', (_req, socket) => { refuseSocket(socket, REFUSALS.unsupported.status, REFUSALS.unsupported.body); });
    server.on('clientError', (error, socket) => {
      this.#log.debug('过滤代理收到格式不对的请求', { code: codeOf(error) });
      if (socket.writable) refuseSocket(socket, REFUSALS.bad_request.status, REFUSALS.bad_request.body);
      else socket.destroy();
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen({ host: LOOPBACK_HOST, port: 0, exclusive: true }, () => {
        server.off('error', reject);
        resolve();
      });
    });
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('过滤代理拿不到监听的端口');
    // Errors in accepting connections when listening can also trigger (e.g., the file description is exhausted)error: No one listens to the process that's going to crash. Here's the log. This port is listening.
    server.on('error', (error) => { this.#log.error('过滤代理的监听端口出错', { port: address.port, code: codeOf(error) }); });
    this.#listeners.set(address.port, { server, sockets });
    return address.port;
  }

  /** Turn off a listening port: no new connections, no cut-in already in (with hung-up marked)abandoned). */
  async closeListener(port: number): Promise<void> {
    const listener = this.#listeners.get(port);
    if (listener === undefined) return;
    this.#listeners.delete(port);
    await new Promise<void>((resolve) => {
      listener.server.close(() => { resolve(); });
      for (const socket of listener.sockets) socket.destroy();
    });
  }

  ports(): readonly number[] {
    return [...this.#listeners.keys()];
  }

  /** The address and port that is listening to is taken from the real listening connection (only 127.0.0.1).*/
  listening(): { host: string; port: number }[] {
    return [...this.#listeners.values()].flatMap(({ server }) => {
      const address = server.address();
      return address === null || typeof address === 'string' ? [] : [{ host: address.address, port: address.port }];
    });
  }

  /** The network logs are hanging.*/
  held(): HeldInfo[] {
    return this.#holds.list();
  }

  /** Close: Hanging as abandoned And notify 05, all wired ports are closed, and when the backstage is finished.*/
  async close(): Promise<void> {
    this.#closed = true;
    await this.#holds.abandonAll();
    await Promise.all(this.ports().map((port) => this.closeListener(port)));
    await Promise.allSettled([...this.#background]);
  }

  /** Backstage mission: to take all the mistakes and not turn them into unprocessed rejections; to wait until they're closed.*/
  #spawn(task: Promise<void>): void {
    const tracked: Promise<void> = task
      .catch((error: unknown) => { this.#log.error('过滤代理的后台处理出错', { reason: describeError(error) }); })
      .finally(() => { this.#background.delete(tracked); });
    this.#background.add(tracked);
  }

  async #onConnect(req: http.IncomingMessage, raw: Duplex, head: Buffer): Promise<void> {
    if (!(raw instanceof net.Socket)) {
      raw.destroy();
      return;
    }
    const client = raw;
    const gone = new AbortController();
    let tunnelled = false;
    client.once('close', () => { gone.abort(); });
    // The client was half closed before the tunnel was taken.http The server is allowed to be half-open, not to turn it off, and it's pressed to go; the half-off after the tunnel is normal.pipeTunnel.
    client.on('end', () => {
      if (tunnelled) return;
      gone.abort();
      client.destroy();
    });
    const reply = (reason: Refusal): void => { refuseSocket(client, REFUSALS[reason].status, REFUSALS[reason].body); };
    try {
      const owner = this.#ownerOf(client);
      if (owner === undefined) return reply('unknown');
      const parsed = parseConnectTarget(req.url ?? '');
      if (!parsed.ok) return reply('bad_request');
      const admission = await this.#admitter.admit({ owner, scheme: 'https', ...parsed.target, gone: gone.signal });
      if (admission.verdict === 'refuse') return reply(admission.reason);
      const dialed = await dialFirst(admission.addresses, parsed.target.port, gone.signal);
      if (!dialed.ok) {
        if (!gone.signal.aborted) reply('unreachable');
        return;
      }
      if (gone.signal.aborted) {
        dialed.socket.destroy();
        return;
      }
      tunnelled = true;
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      // The client doesn't have a single 200 bytes.head It's for the upstream, not for the drop.
      if (head.length > 0) dialed.socket.write(head);
      pipeTunnel(client, dialed.socket);
    } catch (error) {
      this.#log.error('过滤代理处理 CONNECT 时出错', { reason: describeError(error) });
      reply('internal');
    }
  }

  async #onRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const gone = new AbortController();
    res.once('close', () => { gone.abort(); });
    const reply = (reason: Refusal): void => { refuseResponse(res, REFUSALS[reason].status, REFUSALS[reason].body); };
    try {
      const owner = this.#ownerOf(req.socket);
      if (owner === undefined) return reply('unknown');
      const parsed = parseForwardTarget(req.url ?? '');
      if (!parsed.ok) return reply('bad_request');
      const { host, port } = parsed.target;
      const admission = await this.#admitter.admit({ owner, scheme: 'http', host, port, gone: gone.signal });
      if (admission.verdict === 'refuse') return reply(admission.reason);
      const dialed = await dialFirst(admission.addresses, port, gone.signal);
      if (!dialed.ok) {
        if (!gone.signal.aborted) reply('unreachable');
        return;
      }
      if (gone.signal.aborted) {
        dialed.socket.destroy();
        return;
      }
      relayHttp(req, res, dialed.socket, parsed.target, (code) => { this.#log.debug('过滤代理转发 HTTP 时出错', { host, port, code }); });
    } catch (error) {
      this.#log.error('过滤代理处理 HTTP 请求时出错', { reason: describeError(error) });
      reply('internal');
    }
  }

  /** Which connection is running: ask for the injection function; only the connection from the loop is recognized, and not allowed.*/
  #ownerOf(socket: net.Socket): ProxyOwner | undefined {
    const remote = canonicalAddress(socket.remoteAddress ?? '');
    const origin: ConnectionOrigin = { localPort: socket.localPort ?? 0, remoteAddress: socket.remoteAddress ?? '', remotePort: socket.remotePort ?? 0 };
    if (remote === undefined || !(remote.startsWith('127.') || remote === '::1')) {
      this.#log.warn('过滤代理收到不是来自本机回环的连接，已拒绝', { localPort: origin.localPort });
      return undefined;
    }
    const owner = this.#deps.identify(origin);
    if (owner === undefined) this.#log.warn('过滤代理收到认不出是哪次运行的连接，已拒绝', { localPort: origin.localPort });
    return owner;
  }
}
