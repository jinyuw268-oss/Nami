// The tracks before the opening (08 Section 8.1, 8.3 Section 7, 8 Steps, the maximum number of articles in 5.3): the cursor, cursor_ahead Numbers, close the session, complete service.
// Pass.dispatch 1 to 7 steps to get here; return is a wrong response, or a stream that has not yet started (the response head is first written by the listening device).
import type { Clock, ConnContext, IdGenerator, Principal } from '@product/contracts';
import { parseStreamAfter, STREAM_LIMITS, STREAM_PROTOCOL, type StreamId } from '@product/protocol';
import type { DesktopAuth } from '../auth/desktop.js';
import type { GatewayHost } from '../host.js';
import { failure, type ApiResponse } from '../http/respond.js';
import { EventStream, type FrameWriter, type StreamEnd } from './event-stream.js';

export interface StreamHubDeps {
  readonly clock: Clock;
  readonly host: GatewayHost;
  readonly auth: DesktopAuth;
  readonly ids: IdGenerator;
  /** hello.projectionVersion: projection The package version.*/
  readonly projectionVersion: string;
  /** hello.warnings: Checking data directories on startup to arrive (08 Section 8.3 step 1).*/
  readonly warnings: () => 'data_dir_permissions'[];
  /** 08 Section 8.5 stream.primeBytes, Default.*/
  readonly primeBytes?: number;
}

export interface StreamRequest {
  readonly principal: Principal;
  readonly conn: ConnContext;
  readonly query: URLSearchParams;
  readonly lastEventId?: string;
  readonly recheck: () => boolean;
}

export interface OpenedStream {
  readonly streamId: StreamId;
  readonly headers: Readonly<Record<string, string>>;
  start(writer: FrameWriter): Promise<StreamEnd>;
  /** The response head is not written.*/
  cancel(): void;
}

interface Slot { readonly keys: readonly string[]; stream?: EventStream }

const SSE_HEADERS = Object.freeze({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
const TOO_MANY_RETRY_MS = 1000;

export class StreamHub {
  readonly #deps: StreamHubDeps;
  readonly #slots = new Set<Slot>();
  #stopping = false;

  constructor(deps: StreamHubDeps) {
    this.#deps = deps;
  }

  open(req: StreamRequest): ApiResponse | OpenedStream {
    if (this.#stopping) return failure('service_unavailable', '本机服务正在停止', { details: { state: 'stopping' }, retryAfterMs: 1000 });
    const after = parseStreamAfter(req.query.get('after'), req.lastEventId ?? null);
    if (!after.ok) return failure('invalid_body', '推送流的游标不合格', { details: { fields: after.issues.map(({ path, message }) => ({ path, message })) } });
    if (after.value > this.#deps.host.head()) return failure('cursor_ahead', '游标比执行记录的末尾还大，请重新取快照');
    const keys = keysOf(req);
    if (!this.#fits(keys, req.principal)) return failure('too_many_streams', '同时开的推送流太多', { retryAfterMs: TOO_MANY_RETRY_MS });
    const streamId = this.#deps.ids.next('stm');
    const slot: Slot = { keys };
    this.#slots.add(slot);
    const { principal } = req;
    const stream = (writer: FrameWriter): EventStream => new EventStream({
      clock: this.#deps.clock, host: this.#deps.host, after: after.value, primeBytes: this.#deps.primeBytes ?? 0, recheck: req.recheck,
      hello: {
        protocol: STREAM_PROTOCOL, projectionVersion: this.#deps.projectionVersion, transport: req.conn.listener,
        session: principal.kind === 'desktop' ? { scope: 'desktop' } : { scope: 'device', deviceId: principal.deviceId },
        clock: { kind: 'live' }, warnings: this.#deps.warnings(),
      },
    }, writer);
    return {
      streamId,
      headers: { ...SSE_HEADERS, 'X-Stream-Id': streamId },
      start: (writer) => this.#start(principal, slot, stream(writer)),
      cancel: () => {
        if (slot.stream === undefined) this.#slots.delete(slot);
      },
    };
  }

  /** Service stop: no new stream, full level on-line (08 Section 8.3 step 8; grace period is wired by listening device).*/
  stopAll(): void {
    this.#stopping = true;
    for (const slot of [...this.#slots]) {
      if (slot.stream === undefined) this.#slots.delete(slot);
      else slot.stream.close('stopping');
    }
  }

  count(): number {
    return this.#slots.size;
  }

  #fits(keys: readonly string[], principal: Principal): boolean {
    const limitOf = (key: string): number => {
      if (key.startsWith('addr:')) return STREAM_LIMITS.perAddress;
      return principal.kind === 'desktop' ? STREAM_LIMITS.perDesktopSession : STREAM_LIMITS.perDevice;
    };
    const used = [...this.#slots].flatMap((slot) => slot.keys);
    return keys.every((key) => used.filter((held) => held === key).length < limitOf(key));
  }

  async #start(principal: Principal, slot: Slot, stream: EventStream): Promise<StreamEnd> {
    if (!this.#slots.has(slot)) {
      stream.close('stopping');
      return 'stopping';
    }
    slot.stream = stream;
    const sessionId = principal.kind === 'desktop' ? principal.sessionId : undefined;
    const offEnded = sessionId === undefined ? undefined : this.#deps.auth.onSessionEnded((ended) => {
      if (ended === sessionId) stream.close('credentials');
    });
    if (sessionId !== undefined) this.#deps.auth.streamOpened(sessionId);
    try {
      return await stream.run();
    } finally {
      offEnded?.();
      if (sessionId !== undefined) this.#deps.auth.streamClosed(sessionId);
      this.#slots.delete(slot);
    }
  }
}

function keysOf(req: StreamRequest): readonly string[] {
  const owner = req.principal.kind === 'desktop' ? `ssn:${req.principal.sessionId}` : `dev:${req.principal.deviceId}`;
  return [owner, `addr:${req.conn.remoteAddr}`];
}
