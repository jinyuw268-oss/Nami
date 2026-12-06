// 模型夹具服务器（11 第 5.5 节“回放”、第 7.1 节）：把流夹具按记录的 t 间隔和分块原样吐出，给适配器走真实的 HTTP 与 SSE 路径。
// 只听 127.0.0.1（10 的 SR-82）。等待只经注入的 Clock（CR-08）：虚拟时钟下毫秒内跑完，真实时钟下照原节奏；close() 取消还在等的回放。
// 记下每个请求的原文，I-17 要全文搜发往模型服务的请求（11 第 6.2 节）。
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Clock } from '@product/contracts';
import { markTestOnly } from '../accept/test-only.js';
import type { CaptureResponse } from './capture.js';

markTestOnly('@@test-only@@/fixture-server');

export interface FixtureServerOptions {
  /** 第 n 个请求回第 n 份；用完的请求回 599，served 记 false。 */
  readonly responses: readonly CaptureResponse[];
  readonly clock: Clock;
}

export interface RecordedRequest {
  readonly method: string;
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Buffer;
  readonly served: boolean;
}

export interface FixtureServer {
  readonly url: string;            // http://127.0.0.1:<端口>，不带结尾斜杠
  readonly port: number;
  readonly requests: readonly RecordedRequest[];
  close(): Promise<void>;
}

const EXHAUSTED_STATUS = 599;

function flatHeaders(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(req.headers)) {
    if (value !== undefined) out[key] = Array.isArray(value) ? value.join(', ') : value;
  }
  return out;
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pieces: Buffer[] = [];
    req.on('data', (piece: Buffer) => pieces.push(piece));
    req.on('end', () => resolve(Buffer.concat(pieces)));
    req.on('error', reject);
  });
}

async function play(res: ServerResponse, capture: CaptureResponse, sleep: (ms: number) => Promise<void>): Promise<void> {
  res.sendDate = false;   // 回复的字节只由夹具决定，同一份夹具每次相同
  res.writeHead(capture.status, capture.headers);
  res.flushHeaders();
  let previous = 0;
  for (const chunk of capture.chunks) {
    await sleep(chunk.t - previous);
    previous = chunk.t;
    if (res.destroyed) return;
    res.write(chunk.bytes);
  }
  res.end();
}

export async function startFixtureServer(options: FixtureServerOptions): Promise<FixtureServer> {
  const requests: RecordedRequest[] = [];
  const stopping = new AbortController();
  const sleep = (ms: number): Promise<void> => options.clock.sleep(ms, stopping.signal);
  let next = 0;
  const server = createServer((req, res) => {
    void (async () => {   // 不等：每个请求各自回放，失败就断开这条连接，让被测的客户端看到断流
      const body = await readBody(req);
      const capture = options.responses[next];
      next += 1;
      requests.push({ method: req.method ?? '', path: req.url ?? '', headers: flatHeaders(req), body, served: capture !== undefined });
      if (capture === undefined) {
        res.writeHead(EXHAUSTED_STATUS, { 'content-type': 'text/plain; charset=utf-8' });
        res.end(`夹具服务器：只备了 ${options.responses.length} 份回复，这是第 ${next} 个请求`);
        return;
      }
      await play(res, capture, sleep);
    })().catch((error: unknown) => {
      res.destroy(error instanceof Error ? error : new Error(String(error)));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address: string | AddressInfo | null = server.address();
  if (address === null || typeof address === 'string') throw new Error('夹具服务器没有拿到 TCP 端口');
  const { port } = address;
  return {
    url: `http://127.0.0.1:${port}`,
    port,
    requests,
    close: () => new Promise<void>((resolve, reject) => {
      stopping.abort();
      server.close((error) => (error === undefined ? resolve() : reject(error)));
      server.closeAllConnections();
    }),
  };
}
