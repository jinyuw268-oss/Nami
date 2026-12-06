// 故障代理 FaultProxy（11 第 7.1 节）：夹在被测的客户端与夹具服务器之间，让真实的 HTTP 与 SSE 路径走一遍断网、报错、限速、断流。
// 按 TCP 连接取故障：第 n 条连接用 faults[n]，超出的照常转发；客户端复用连接时几个请求共用一条（V-11-12 要实测客户端的表现）。
// 只听 127.0.0.1（10 的 SR-82）。等待只经注入的 Clock（CR-08）；close() 取消还在等的计时。
import { STATUS_CODES } from 'node:http';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import type { Clock } from '@product/contracts';
import { markTestOnly } from '../accept/test-only.js';
import { ChunkedDecoder, readResponseHead, type ResponseHead } from './http-body.js';

markTestOnly('@@test-only@@/fault-proxy');

export type CutEnd = 'close' | 'reset';

export type Fault =
  | { readonly kind: 'pass' }
  | { readonly kind: 'reset' }                                                    // 连上就重置
  | { readonly kind: 'blackhole' }                                                // 收下不回，也不转发
  | { readonly kind: 'cut_after'; readonly bytes: number; readonly end?: CutEnd } // 转发前 bytes 个回复字节（含响应头）后断开
  | { readonly kind: 'cut_after'; readonly ms: number; readonly end?: CutEnd }    // 从第一个回复字节起等 ms 后断开
  | { readonly kind: 'slow'; readonly bytesPerWrite: number; readonly gapMs: number }
  // 回复体转到第 afterBodyBytes 个字节（回复更短就转完）后插入 frame 并断开；响应头去掉分块编码，改为读到连接关闭
  | { readonly kind: 'stream_error'; readonly afterBodyBytes: number; readonly frame: string }
  | { readonly kind: 'status'; readonly status: number; readonly body?: string; readonly headers?: Readonly<Record<string, string>> };

export interface FaultProxyOptions {
  readonly target: { readonly port: number };   // 夹具服务器，在 127.0.0.1 上
  readonly faults: readonly Fault[];
  readonly clock: Clock;
}

export interface ProxyConnection {
  readonly fault: Fault['kind'];
  fromClient: number;   // 收到的请求字节数
  toClient: number;     // 交给客户端的回复字节数
  clientError?: string; // 客户端那一侧的连接错误（多半是被测的客户端自己断开）
}

export interface FaultProxy {
  readonly url: string;
  readonly port: number;
  readonly connections: readonly ProxyConnection[];
  /** 第 index 条连接收到至少 bytes 个请求字节时兑现。 */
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

// 请求头读完、按 content-length 读完请求体后再回，免得客户端还在写就被关掉。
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

type Handle = ((piece: Buffer) => Promise<boolean>) & { readonly atEnd?: () => void };   // false：不再转发；atEnd 在夹具服务器关闭回复时调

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
          void sleep(fault.ms).then(() => { fired = true; cut(client, upstream, fault.end); }, (error: unknown) => {   // 不等：到点在旁边断开，转发照常进行
            client.destroy(error instanceof Error ? error : new Error(String(error)));   // 代理关闭取消了计时，连接本来也要断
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
    void handle(piece).then((go) => { if (go) upstream.resume(); }, (error: unknown) => {   // 不等：事件回调里排队处理，处理完才 resume，顺序由 pause 保证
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
