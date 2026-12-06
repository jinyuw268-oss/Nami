// 过滤代理 EgressProxy（06 第 4.3 节）：沙箱里的命令联网的唯一出口。只在本机回环地址上监听，只认 HTTP CONNECT 和绝对地址形式的明文 HTTP，
// 不支持 SOCKS，不解密 HTTPS，只看主机名和端口。一个连接进来：
//   1. 问注入的 identify：这条连接是哪次运行的（怎么认由装配处定；认不出一律拒绝）；
//   2. 交给 Admitter（admission.ts）：解析、问 05 的 decideSite、放行 / 拒绝 / 挂起；
//   3. 放行：只连判过的那个地址，CONNECT 接成隧道，HTTP 请求转出去、回应转回来；拒绝：回对应的状态码。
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

  /** 在回环地址上再开一个监听端口，端口由系统分配，返回端口号。只监听 127.0.0.1，不监听局域网。 */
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
    // 开始监听以后接受连接出错（比如文件描述符用完）也会触发 error：没人听的话进程会崩，这里记日志，这个端口照旧在听。
    server.on('error', (error) => { this.#log.error('过滤代理的监听端口出错', { port: address.port, code: codeOf(error) }); });
    this.#listeners.set(address.port, { server, sockets });
    return address.port;
  }

  /** 关掉一个监听端口：不再接新连接，已连进来的断开（挂起的随之记为 abandoned）。 */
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

  /** 正在监听的地址和端口，取自真实的监听连接（只会是 127.0.0.1）。 */
  listening(): { host: string; port: number }[] {
    return [...this.#listeners.values()].flatMap(({ server }) => {
      const address = server.address();
      return address === null || typeof address === 'string' ? [] : [{ host: address.address, port: address.port }];
    });
  }

  /** 现在挂着的联网记录（诊断用）。 */
  held(): HeldInfo[] {
    return this.#holds.list();
  }

  /** 关闭：挂起的记为 abandoned 并通知 05，所有监听端口关掉，等后台的事做完。 */
  async close(): Promise<void> {
    this.#closed = true;
    await this.#holds.abandonAll();
    await Promise.all(this.ports().map((port) => this.closeListener(port)));
    await Promise.allSettled([...this.#background]);
  }

  /** 后台任务：自己兜住所有错误，不让异常变成没人处理的拒绝；关闭时等它们做完。 */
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
    // 接隧道之前客户端就半关闭了（先走一步）：http 服务器的连接允许半开，不会自己关，这里按走了处理；接上隧道以后半关闭是正常的对接，交给 pipeTunnel。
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
      // 客户端不等 200 就发出的头几个字节（head）是给上游的，不能丢。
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

  /** 这条连接是哪次运行的：问注入的函数；只认来自回环的连接，认不出的不放行。 */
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
