// Two transmissions pushed (08 Section 8.5): sse It's a long connection. Press.SSE Frame reading; poll It's a string.GET /poll Both hand over the same, verified.StreamFrame (CR-03).
// The transmissions are just bringing the frames over; sequence, undecided, reconnected.stream.ts.ws Wait.H-13 Conclusions and recommendations ws Dependency (08 § 8.6), not here.
import {
  API_PREFIX, id, liveChannelParam, parseJson, pollResponse, streamFrame, type LiveChannel, type Seq, type StreamFrame, type StreamId,
} from '@product/protocol';
import { errorFromResponse, type ApiError } from './errors.js';
import { retryAfterMs, type HttpContext } from './http.js';
import { SseParser } from './sse-parser.js';

export type TransportEnd =
  | { readonly kind: 'closed' }                                                              // The service has been shut down, it's not. It's broken.
  | { readonly kind: 'rejected'; readonly error: ApiError; readonly retryAfterMs: number }   // No, it's not.2xx
  | { readonly kind: 'malformed' };                                                          // Frame or Reaction Disqualification

export interface TransportSink {
  bytes(): void;                         // Bytes received: Response head, each piece of data
  frame(frame: StreamFrame): boolean;    // One frame; back false It means no more backs. The transmission stops. No more calls.
  streamId(streamId: StreamId): void;
  end(end: TransportEnd): void;          // The transmission ends with a transfer.
}

/** Transfer from the status machine every connection: from which serial number to which, flow identification, temporary channel to which to subscribe.*/
export interface Cursor { after(): Seq; streamId(): StreamId | undefined; live(): readonly LiveChannel[] }

export interface TransportRun { stop(): void }

/** poll It's...wait (08 Section 8.5: Default 1000, max 1500).*/
export const POLL_WAIT_MS = 1000;

const streamIdSchema = id('stm');

function headersFor(ctx: HttpContext, extra: Readonly<Record<string, string>>): Record<string, string> {
  const token = ctx.credentials.get();
  return token === null ? { ...extra } : { ...extra, Authorization: `Bearer ${token}` };
}

// Connection Error (%1)fetch And read the flow into the norms.TypeError) or by stop Abort, it's all "the connection's gone"; the other mistake is the defect, throw it back.
function lost(error: unknown, signal: AbortSignal): boolean {
  if (signal.aborted || error instanceof TypeError) return true;
  throw error;
}

interface Control {
  readonly signal: AbortSignal;
  stopped(): boolean;
  finish(end: TransportEnd): void;   // Transfer self-end: turn off the connection, report to sink.end
  halt(): void;                      // sink No more frame behind: turn off the connection and don't retrace.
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
  // void: End of period sink.end (a) Reporting; body It's just a flaw that's thrown in it and makes it an unprocessed rejection.
  void body(control);
  return { stop: halt };
}

async function rejected(response: Response, signal: AbortSignal): Promise<TransportEnd> {
  let text = '';
  try {
    text = await response.text();
  } catch (error) {
    // Expected failure: no connection when reading the wrong response, treated as empty (in bad_response).
    lost(error, signal);
  }
  return { kind: 'rejected', error: errorFromResponse(response.status, text, response.headers), retryAfterMs: retryAfterMs(response.headers) };
}

// Hand over a batch of frames; if you fail to qualify malformed, sink I'll just...halt Back.true It means you can read it.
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
