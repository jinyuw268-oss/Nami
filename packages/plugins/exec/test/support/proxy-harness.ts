// Public: fake uplink on the loop, a well-spelled set of agents and a client who speaks to the agent.
// All are on 127.0.0.1 and the port is allocated by the system; domain names are analysed by the parse function injected in the test, without touching the real external network (see also the table below).CR-15).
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
  /** How many connections have you received?*/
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

/** Back to the ring.TCP Echo server: Received what it is.host Default 127.0.0.1.*/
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
  /** Tie to default subject (%1)agentId, rootTaskId The proxy port.*/
  readonly port: number;
  /** Default subject starts running at once.*/
  begin(): RunHandle;
  /** One more listening port, tied to another subject; or not, the default subject.*/
  listenFor(owner?: { agentId: AgentId; rootTaskId: TaskId }): Promise<number>;
  events(type: EventType): Promise<EventEnvelope[]>;
  close(): Promise<void>;
}

export interface HarnessOptions {
  /** Test your own recognition (e.g., port pool); no.undefined Back to the moment.listenFor The port.*/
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

// - client speaking to the agent -

export interface TunnelResult { status: number; body: string; socket: net.Socket | undefined }

/** Let's go.CONNECT authority; 2xx Give me the tunnel connection, or you give me the status code and the text.*/
export function openTunnel(proxyPort: number, authority: string): Promise<TunnelResult> {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port: proxyPort, method: 'CONNECT', path: authority });
    request.once('connect', (response, socket, head) => {
      const status = response.statusCode ?? 0;
      if (status >= 200 && status < 300) {
        resolve({ status, body: '', socket });
        return;
      }
      // Node Yeah.CONNECT Anything you say, you go.connect Event: No 2xx- Yes, read the text as a refusal to return. The connection is no longer in use.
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

/** Put a section in the tunnel that's been passed, take back a section.*/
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

/** Send the original bytes directly until the other side closes.*/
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

/** Write the parsing function into a table: name, address; name not on the table failed to resolve. By the way, each name was deciphered several times.*/
export function resolverOf(table: Record<string, readonly string[]>): HostResolver & { calls: string[] } {
  const calls: string[] = [];
  const resolve = (host: string): Promise<readonly string[]> => {
    calls.push(host);
    const found = table[host];
    return found === undefined ? Promise.reject(new Error(`ENOTFOUND ${host}`)) : Promise.resolve(found);
  };
  return Object.assign(resolve, { calls });
}
