// Model kit server (11 Section 5.5 "Release", Section 7.1): Record flow kit t The space and the pieces are coming out. Let's get the adapter out of there.HTTP and SSE Path.
// 127.0.0.1 for only SR-82 Waiting for only injections Clock (CR-08): Virtual clock runs in milliseconds, real clock follows the same rhythm; close () Cancel the still-waiting playback.
// And write down the originals of each request.I-17 Request for full text search for model service (11 Section 6.2).
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Clock } from '@product/contracts';
import { markTestOnly } from '../accept/test-only.js';
import type { CaptureResponse } from './capture.js';

markTestOnly('@@test-only@@/fixture-server');

export interface FixtureServerOptions {
  /** I'm sorry.n I'm asking you back.n: Revert to 599 after the request, served Remember false. */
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
  readonly url: string;            // http://127.0.0.1:< Port > without end slash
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
  res.sendDate = false;   // The bytes of the reply are determined only by the binder, which is the same as the one and the same clip.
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
    void (async () => {   // Different: each request is recoiled, and the failure is to disconnect the connection so that the detected client can see the breakup.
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
