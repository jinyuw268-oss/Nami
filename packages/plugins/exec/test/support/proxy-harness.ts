// 过滤代理测试的公用件：回环上的假上游、拼好的整套代理，和对着代理说话的客户端。
// 一切都在 127.0.0.1 上，端口都由系统分配；域名由测试里注入的解析函数解析，不碰真实的外部网络（CR-15）。
import http from 'node:http';
import net from 'node:net';
import type { AgentId, EventEnvelope, EventType, TaskId } from '@product/protocol';
import type { MemoryJournal, SeededIds } from '@product/testkit';
import { EgressProxy } from '../../src/proxy/egress-proxy.js';
import { ProxyRuns, type RunHandle } from '../../src/proxy/runs.js';
import type { ConnectionOrigin, HostResolver, ProxyOwner } from '../../src/proxy/types.js';
import { eventsOf, fakeCore, type FakePolicy, type SpyLogger } from './proxy-fakes.js';

export interface Upstream {
  readonly port: number;
  /** 收到过多少条连接。 */
  connections(): number;
  close(): Promise<void>;
}

export function closeServer(server: net.Server, sockets: Set<net.Socket>): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => { resolve(); });
    for (const socket of sockets) socket.destroy();
  });
}

export function listenOnLoopback(server: net.Server, host = '127.0.0.1'): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen({ host, port: 0 }, () => {
      const address = server.address();
      if (address === null || typeof address === 'string') reject(new Error('没有端口'));
      else resolve(address.port);
    });
  });
}

/** 回环上的 TCP 回声服务器：收到什么原样回什么。host 默认 127.0.0.1。 */
export async function startEcho(host = '127.0.0.1'): Promise<Upstream> {
  const sockets = new Set<net.Socket>();
  let count = 0;
  const server = net.createServer((socket) => {
    count += 1;
    sockets.add(socket);
    socket.on('close', () => { sockets.delete(socket); });
    socket.on('error', () => { socket.destroy(); });
    socket.pipe(socket);
  });
  const port = await listenOnLoopback(server, host);
  return { port, connections: () => count, close: () => closeServer(server, sockets) };
}

export interface Harness {
  readonly proxy: EgressProxy;
  readonly runs: ProxyRuns;
  readonly journal: MemoryJournal;
  readonly policy: FakePolicy;
  readonly log: SpyLogger;
  readonly ids: SeededIds;
  readonly agentId: AgentId;
  readonly rootTaskId: TaskId;
  /** 绑给默认主体（agentId、rootTaskId）的代理端口。 */
  readonly port: number;
  /** 默认主体开始一次运行。 */
  begin(): RunHandle;
  /** 再开一个监听端口，绑给另一个主体；不给就是默认主体。 */
  listenFor(owner?: { agentId: AgentId; rootTaskId: TaskId }): Promise<number>;
  events(type: EventType): Promise<EventEnvelope[]>;
  close(): Promise<void>;
}

export interface HarnessOptions {
  /** 测试自己的认法（比如端口池）；认不出（undefined）时退回到 listenFor 绑的端口。 */
  identify?: (origin: ConnectionOrigin, runs: ProxyRuns) => ProxyOwner | undefined;
  resolve?: HostResolver;
  netAllowAll?: (owner: ProxyOwner) => boolean;
  maxConnectionsPerPort?: number;
}

export async function harness(options: HarnessOptions = {}): Promise<Harness> {
  const { ids, journal, policy, log } = fakeCore();
  const runs = new ProxyRuns();
  const agentId = ids.next('agt');
  const rootTaskId = ids.next('tsk');
  const bound = new Map<number, { agentId: AgentId; rootTaskId: TaskId }>();
  const identify = (origin: ConnectionOrigin): ProxyOwner | undefined => {
    const custom = options.identify?.(origin, runs);
    if (custom !== undefined) return custom;
    const who = bound.get(origin.localPort);
    return who === undefined ? undefined : runs.ownerOf(who.agentId, who.rootTaskId);
  };
  const proxy = new EgressProxy({
    ids, journal, policy, identify, log,
    ...(options.resolve === undefined ? {} : { resolve: options.resolve }),
    ...(options.netAllowAll === undefined ? {} : { netAllowAll: options.netAllowAll }),
    ...(options.maxConnectionsPerPort === undefined ? {} : { maxConnectionsPerPort: options.maxConnectionsPerPort }),
  });
  const listenFor = async (owner = { agentId, rootTaskId }): Promise<number> => {
    const port = await proxy.listen();
    bound.set(port, owner);
    return port;
  };
  const port = await listenFor();
  return {
    proxy, runs, journal, policy, log, ids, agentId, rootTaskId, port,
    begin: () => runs.begin({ agentId, rootTaskId, runId: ids.next('run'), toolCallId: ids.next('tcl') }),
    listenFor, events: (type) => eventsOf(journal, type), close: () => proxy.close(),
  };
}

// ---- 对着代理说话的客户端 ----

export interface TunnelResult { status: number; body: string; socket: net.Socket | undefined }

/** 发 CONNECT authority；2xx 就给出隧道的连接，否则给出状态码和回应正文。 */
export function openTunnel(proxyPort: number, authority: string): Promise<TunnelResult> {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port: proxyPort, method: 'CONNECT', path: authority });
    request.once('connect', (response, socket, head) => {
      const status = response.statusCode ?? 0;
      if (status >= 200 && status < 300) {
        resolve({ status, body: '', socket });
        return;
      }
      // Node 对 CONNECT 的任何回应都走 connect 事件：不是 2xx 的，把正文读完当拒绝返回，连接不再用。
      const chunks: Buffer[] = [head];
      socket.on('data', (chunk: Buffer) => { chunks.push(chunk); });
      socket.on('error', () => { socket.destroy(); });
      socket.once('close', () => { resolve({ status, body: Buffer.concat(chunks).toString('utf8'), socket: undefined }); });
    });
    request.once('response', (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => { chunks.push(chunk); });
      response.on('end', () => { resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8'), socket: undefined }); });
    });
    request.once('error', reject);
    request.end();
  });
}

/** 在已通的隧道里发一段、收回一段（回声服务器）。 */
export function echoThrough(socket: net.Socket, text: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const onData = (chunk: Buffer): void => {
      chunks.push(chunk);
      if (Buffer.concat(chunks).length >= Buffer.byteLength(text)) {
        socket.off('data', onData);
        resolve(Buffer.concat(chunks).toString('utf8'));
      }
    };
    socket.on('data', onData);
    socket.once('error', reject);
    socket.write(text);
  });
}

/** 直接发原始字节，读到对方关闭为止（用来发格式不对的请求）。 */
export function rawExchange(proxyPort: number, text: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port: proxyPort });
    const chunks: Buffer[] = [];
    socket.on('data', (chunk: Buffer) => { chunks.push(chunk); });
    socket.once('close', () => { resolve(Buffer.concat(chunks).toString('utf8')); });
    socket.once('error', reject);
    socket.write(text);
  });
}

/** 把解析函数写成一张表：名字 → 地址；表里没有的名字解析失败。顺便记下每个名字被解析了几次。 */
export function resolverOf(table: Record<string, readonly string[]>): HostResolver & { calls: string[] } {
  const calls: string[] = [];
  const resolve = (host: string): Promise<readonly string[]> => {
    calls.push(host);
    const found = table[host];
    return found === undefined ? Promise.reject(new Error(`ENOTFOUND ${host}`)) : Promise.resolve(found);
  };
  return Object.assign(resolve, { calls });
}
