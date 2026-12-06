// 推送流的两种传输（08 第 8.5 节）：sse 是一条长连接，按 SSE 帧读；poll 是一串 GET /poll。两者交出同样的、校验过的 StreamFrame（CR-03）。
// 传输只管把帧运过来；顺序、断开判定、重连在 stream.ts。ws 要等 H-13 的结论和 ws 依赖（08 第 8.6 节），这里没有。
import {
  API_PREFIX, id, liveChannelParam, parseJson, pollResponse, streamFrame, type LiveChannel, type Seq, type StreamFrame, type StreamId,
} from '@product/protocol';
import { errorFromResponse, type ApiError } from './errors.js';
import { retryAfterMs, type HttpContext } from './http.js';
import { SseParser } from './sse-parser.js';

export type TransportEnd =
  | { readonly kind: 'closed' }                                                              // 服务端关了连接、连不上、读的时候断了
  | { readonly kind: 'rejected'; readonly error: ApiError; readonly retryAfterMs: number }   // 回应不是 2xx
  | { readonly kind: 'malformed' };                                                          // 帧或回应体不合格

export interface TransportSink {
  bytes(): void;                         // 收到了字节：回应头、每一块数据
  frame(frame: StreamFrame): boolean;    // 交一帧；回 false 表示不要后面的了，传输就此停下、不再回调
  streamId(streamId: StreamId): void;
  end(end: TransportEnd): void;          // 传输自己结束时调一次
}

/** 传输每次连接时从状态机取：从哪个序号接着要、流标识、要订阅的临时频道。 */
export interface Cursor { after(): Seq; streamId(): StreamId | undefined; live(): readonly LiveChannel[] }

export interface TransportRun { stop(): void }

/** poll 的 wait（08 第 8.5 节：默认 1000，最大 1500）。 */
export const POLL_WAIT_MS = 1000;

const streamIdSchema = id('stm');

function headersFor(ctx: HttpContext, extra: Readonly<Record<string, string>>): Record<string, string> {
  const token = ctx.credentials.get();
  return token === null ? { ...extra } : { ...extra, Authorization: `Bearer ${token}` };
}

// 连接出错（fetch 与读流在规范里抛 TypeError）或被 stop 中止，都算“这条连接没了”；别的错误是缺陷，重新抛出。
function lost(error: unknown, signal: AbortSignal): boolean {
  if (signal.aborted || error instanceof TypeError) return true;
  throw error;
}

interface Control {
  readonly signal: AbortSignal;
  stopped(): boolean;
  finish(end: TransportEnd): void;   // 传输自己结束：关连接，报给 sink.end
  halt(): void;                      // sink 不要后面的帧了：关连接，不再回调
}

function start(body: (control: Control) => Promise<void>, sink: TransportSink): TransportRun {
  const controller = new AbortController();
  let done = false;
  const halt = (): void => {
    done = true;
    controller.abort();
  };
  const control: Control = {
    signal: controller.signal,
    stopped: () => done,
    finish: (end) => {
      if (done) return;
      halt();
      sink.end(end);
    },
    halt,
  };
  // void：结束经 sink.end 报告；body 里抛出的只会是缺陷，让它成为未处理的拒绝。
  void body(control);
  return { stop: halt };
}

async function rejected(response: Response, signal: AbortSignal): Promise<TransportEnd> {
  let text = '';
  try {
    text = await response.text();
  } catch (error) {
    // 预期失败：读错误回应体时连接没了，按空体处理（成 bad_response）。
    lost(error, signal);
  }
  return { kind: 'rejected', error: errorFromResponse(response.status, text, response.headers), retryAfterMs: retryAfterMs(response.headers) };
}

// 交一批帧；不合格就 malformed，sink 不要了就 halt。回 true 表示可以接着读。
function deliver(texts: readonly string[] | readonly StreamFrame[], sink: TransportSink, control: Control): boolean {
  for (const item of texts) {
    let frame: StreamFrame;
    if (typeof item === 'string') {
      const parsed = parseJson(item, streamFrame);
      if (!parsed.ok) {
        control.finish({ kind: 'malformed' });
        return false;
      }
      frame = parsed.value;
    } else {
      frame = item;
    }
    if (!sink.frame(frame)) control.halt();
    if (control.stopped()) return false;
  }
  return true;
}

export function runSse(ctx: HttpContext, cursor: Cursor, sink: TransportSink): TransportRun {
  return start(async (control) => {
    const { signal } = control;
    const query = new URLSearchParams({ after: String(cursor.after()) });
    for (const channel of cursor.live()) query.append('live', liveChannelParam(channel));
    let response: Response;
    try {
      response = await ctx.fetch(`${ctx.baseUrl}${API_PREFIX}/stream?${query.toString()}`, { headers: headersFor(ctx, { Accept: 'text/event-stream' }), signal });
    } catch (error) {
      if (lost(error, signal)) control.finish({ kind: 'closed' });
      return;
    }
    if (control.stopped()) return;
    sink.bytes();
    if (response.status !== 200 || response.body === null) {
      control.finish(response.status === 200 ? { kind: 'closed' } : await rejected(response, signal));
      return;
    }
    const given = streamIdSchema.check(response.headers.get('x-stream-id'));
    if (given.ok) sink.streamId(given.value);
    const reader = response.body.getReader();
    const parser = new SseParser();
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch (error) {
        if (lost(error, signal)) control.finish({ kind: 'closed' });
        return;
      }
      if (control.stopped()) return;
      if (chunk.done) {
        control.finish({ kind: 'closed' });
        return;
      }
      sink.bytes();
      if (!deliver(parser.push(chunk.value).map((event) => event.data), sink, control)) return;
    }
  }, sink);
}

export function runPoll(ctx: HttpContext, cursor: Cursor, sink: TransportSink): TransportRun {
  return start(async (control) => {
    const { signal } = control;
    for (;;) {
      const query = new URLSearchParams({ after: String(cursor.after()), wait: String(POLL_WAIT_MS) });
      const known = cursor.streamId();
      let response: Response;
      let text: string;
      try {
        response = await ctx.fetch(`${ctx.baseUrl}${API_PREFIX}/poll?${query.toString()}`, { headers: headersFor(ctx, known === undefined ? {} : { 'X-Stream-Id': known }), signal });
        if (response.status !== 200) {
          control.finish(await rejected(response, signal));
          return;
        }
        text = await response.text();
      } catch (error) {
        if (lost(error, signal)) control.finish({ kind: 'closed' });
        return;
      }
      if (control.stopped()) return;
      sink.bytes();
      const given = streamIdSchema.check(response.headers.get('x-stream-id'));
      if (known === undefined && given.ok) sink.streamId(given.value);
      const parsed = parseJson(text, pollResponse);
      if (!parsed.ok) {
        control.finish({ kind: 'malformed' });
        return;
      }
      if (!deliver(parsed.value.frames, sink, control)) return;
    }
  }, sink);
}
