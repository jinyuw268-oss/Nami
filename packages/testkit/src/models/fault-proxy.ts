// Fault agent.FaultProxy (11) Section 7.1: between the detected client and the device server, to make the real HTTP and SSE The path goes through the grid, wrongs, speed limits, cut.
// Press TCP Connection failure: No.n Bar Connection faults[n], excess forwarding as usual; several requests were shared when the client re-interconnected (V-11-12 To measure client performance.
// 127.0.0.1 for only SR-82 Waiting for only injections Clock (CR-08); close () Cancel the waiting time.
import { STATUS_CODES } from 'node:http';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import type { Clock } from '@product/contracts';
import { markTestOnly } from '../accept/test-only.js';
import { ChunkedDecoder, readResponseHead, type ResponseHead } from './http-body.js';

markTestOnly('@@test-only@@/fault-proxy');

export type CutEnd = 'close' | 'reset';

export type Fault =
  | { readonly kind: 'pass' }
  | { readonly kind: 'reset' }                                                    // Reset the connection.
  | { readonly kind: 'blackhole' }                                                // I'll take it back. I'll never forward it.
  | { readonly kind: 'cut_after'; readonly bytes: number; readonly end?: CutEnd } // Before forwarding bytes Disconnect after a byte (with response head)
  | { readonly kind: 'cut_after'; readonly ms: number; readonly end?: CutEnd }    // From the first byte of the response ms Disconnected from the back
  | { readonly kind: 'slow'; readonly bytesPerWrite: number; readonly gapMs: number }
  // Reply to the first afterBodyBytes Insert byte after (respond to shorter and then complete)frame;reverse the section code to read the connection closed
  | { readonly kind: 'stream_error'; readonly afterBodyBytes: number; readonly frame: string }
  | { readonly kind: 'status'; readonly status: number; readonly body?: string; readonly headers?: Readonly<Record<string, string>> };

export interface FaultProxyOptions {
  readonly target: { readonly port: number };   // Plugin server, on 127.0.0.1
  readonly faults: readonly Fault[];
  readonly clock: Clock;
}

export interface ProxyConnection {
  readonly fault: Fault['kind'];
  fromClient: number;   // Bytes of requests received
  toClient: number;     // Number of bytes of responses given to client
  clientError?: string; // The connection error on the other side of the client (mostly the detected client itself disconnected)
}

export interface FaultProxy {
  readonly url: string;
  readonly port: number;
  readonly connections: readonly ProxyConnection[];
  /** I'm sorry.index At least the link is received bytes A byte on the request.*/
  received(index: number, bytes: number): Promise<void>;
  close(): Promise<void>;
}

const PASS: Fault = { kind: 'pass' };
const HEAD_END = Buffer.from('\r\n\r\n');

function cut(client: Socket, upstream: Socket | undefined, end: CutEnd | undefined): void {
  upstream?.destroy();
  if (end === 'reset') client.resetAndDestroy();
  else client.end();
}

// Please finish your first reading. Press.content-length Read the request and return it before the client closes.
function requestComplete(seen: Buffer): boolean {
  const headEnd = seen.indexOf(HEAD_END);
  if (headEnd < 0) return false;
  const length = /\r\ncontent-length:\s*(\d+)/i.exec(seen.subarray(0, headEnd).toString('latin1'));
  return seen.length - (headEnd + HEAD_END.length) >= Number(length?.[1] ?? 0);
}

function statusResponse(fault: Extract<Fault, { kind: 'status' }>): Buffer {
  const body = Buffer.from(fault.body ?? '', 'utf8');
  const headers: Record<string, string> = { ...fault.headers, 'content-length': String(body.length), connection: 'close' };
  const head = [`HTTP/1.1 ${fault.status} ${STATUS_CODES[fault.status] ?? 'Unknown'}`,
    ...Object.entries(headers).map(([key, value]) => `${key}: ${value}`)].join('\r\n');
  return Buffer.concat([Buffer.from(`${head}\r\n\r\n`, 'latin1'), body]);
}

type Handle = ((piece: Buffer) => Promise<boolean>) & { readonly atEnd?: () => void };   // false_: not to be forwarded; atEnd Tune when the plugin is off the server

function forwardHandle(fault: Fault, client: Socket, upstream: Socket, stats: ProxyConnection, sleep: (ms: number) => Promise<void>): Handle {
  const deliver = (piece: Buffer): void => {
    if (client.destroyed || piece.length === 0) return;
    stats.toClient += piece.length;
    client.write(piece);
  };
  switch (fault.kind) {
    case 'cut_after': {
      if ('bytes' in fault) {
        let left = fault.bytes;
        return async (piece) => {
          deliver(piece.subarray(0, left));
          left -= Math.min(left, piece.length);
          if (left > 0) return true;
          cut(client, upstream, fault.end);
          return false;
        };
      }
      let fired = false;
      let started = false;
      return async (piece) => {
        if (!started) {
          started = true;
          void sleep(fault.ms).then(() => { fired = true; cut(client, upstream, fault.end); }, (error: unknown) => {   // Different: point is disconnected, retransmitting is routine
            client.destroy(error instanceof Error ? error : new Error(String(error)));   // The agent shut down the clock. The connection was to be cut off.
          });
        }
        if (!fired) deliver(piece);
        return !fired;
      };
    }
    case 'slow': {
      let first = true;
      return async (piece) => {
        for (let at = 0; at < piece.length; at += fault.bytesPerWrite) {
          if (!first) await sleep(fault.gapMs);
          first = false;
          deliver(piece.subarray(at, at + fault.bytesPerWrite));
        }
        return true;
      };
    }
    case 'stream_error': {
      let head: ResponseHead | undefined;
      let seen = Buffer.alloc(0);
      let left = fault.afterBodyBytes;
      let done = false;
      const decoder = new ChunkedDecoder();
      const inject = (): void => {
        if (done || head === undefined) return;
        done = true;
        deliver(Buffer.from(fault.frame, 'utf8'));
        cut(client, upstream, 'close');
      };
      const handle = async (piece: Buffer): Promise<boolean> => {
        let body = piece;
        if (head === undefined) {
          seen = Buffer.concat([seen, piece]);
          head = readResponseHead(seen);
          if (head === undefined) return true;
          deliver(head.rewritten);
          body = head.rest;
        }
        const bytes = head.chunked ? decoder.push(body) : body;
        deliver(bytes.subarray(0, left));
        left -= Math.min(left, bytes.length);
        if (left === 0) inject();
        return !done;
      };
      return Object.assign(handle, { atEnd: inject });
    }
    default:
      return async (piece) => { deliver(piece); return true; };
  }
}

function relay(client: Socket, port: number, fault: Fault, stats: ProxyConnection, sleep: (ms: number) => Promise<void>, sockets: Set<Socket>): void {
  const upstream = connect(port, '127.0.0.1');
  sockets.add(upstream);
  upstream.on('close', () => sockets.delete(upstream));
  const handle = forwardHandle(fault, client, upstream, stats, sleep);
  client.on('data', (piece: Buffer) => upstream.write(piece));
  client.on('close', () => upstream.destroy());
  upstream.on('error', (error) => client.destroy(error));
  upstream.on('end', () => {
    handle.atEnd?.();
    if (!client.destroyed) client.end();
  });
  upstream.on('data', (piece: Buffer) => {
    upstream.pause();
    void handle(piece).then((go) => { if (go) upstream.resume(); }, (error: unknown) => {   // Different: Incidents are being queued back and processed only after resume by pause Promise.
      client.destroy(error instanceof Error ? error : new Error(String(error)));
    });
  });
}

export async function startFaultProxy(options: FaultProxyOptions): Promise<FaultProxy> {
  const connections: ProxyConnection[] = [];
  const stopping = new AbortController();
  const sleep = (ms: number): Promise<void> => options.clock.sleep(ms, stopping.signal);
  const sockets = new Set<Socket>();
  const waiters: { index: number; bytes: number; done: () => void }[] = [];
  const settle = (): void => {
    for (const waiter of [...waiters]) {
      if ((connections[waiter.index]?.fromClient ?? 0) >= waiter.bytes) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.done();
      }
    }
  };
  const server = createServer((client) => {
    const fault = options.faults[connections.length] ?? PASS;
    const stats: ProxyConnection = { fault: fault.kind, fromClient: 0, toClient: 0 };
    connections.push(stats);
    sockets.add(client);
    client.on('close', () => sockets.delete(client));
    client.on('error', (error: NodeJS.ErrnoException) => { stats.clientError = error.code ?? error.message; });
    let seen = Buffer.alloc(0);
    client.on('data', (piece: Buffer) => {
      stats.fromClient += piece.length;
      settle();
      if (fault.kind !== 'status' || client.writableEnded) return;
      seen = Buffer.concat([seen, piece]);
      if (requestComplete(seen)) {
        const response = statusResponse(fault);
        stats.toClient += response.length;
        client.end(response);
      }
    });
    if (fault.kind === 'reset') client.resetAndDestroy();
    else if (fault.kind !== 'blackhole' && fault.kind !== 'status') relay(client, options.target.port, fault, stats, sleep, sockets);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address: string | AddressInfo | null = server.address();
  if (address === null || typeof address === 'string') throw new Error('故障代理没有拿到 TCP 端口');
  return {
    url: `http://127.0.0.1:${address.port}`,
    port: address.port,
    connections,
    received: (index, bytes) => new Promise<void>((done) => { waiters.push({ index, bytes, done }); settle(); }),
    close: () => new Promise<void>((resolve, reject) => {
      stopping.abort();
      server.close((error) => (error === undefined ? resolve() : reject(error)));
      for (const socket of sockets) socket.destroy();
    }),
  };
}
