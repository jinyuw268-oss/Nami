// Long-term round of inquiries (Section 8.5)poll Backtrack I: Each request is a normal request in the state of {or]frames, cursor♪ The semantics of frame ♪SSE Same.
// First request not brought.X-Stream-Id: Back hello And respond head flow identification; then bring it along, and wait as long as there are no incidents.wait milliseconds, back to one.heartbeat.
// Not supporting the frame. The stream is just one note.caught_up We're on track. We're over.idleMs Forget it if no one comes. Then we'll start with a new one.hello).
import type { Clock, ConnContext, IdGenerator, Principal } from '@product/contracts';
import { parseStreamAfter, STREAM_PROTOCOL, type EpochMs, type EventEnvelope, type Seq, type StreamFrame } from '@product/protocol';
import type { GatewayHost } from '../host.js';
import { failure, jsonText, type ApiResponse } from '../http/respond.js';

export const POLL_LIMITS = Object.freeze({
  defaultWaitMs: 1000,   // 8.5: wait Default 1000, max 1500
  maxWaitMs: 1500,
  maxEvents: 1000,       // Provisional: maximum number of incident frames at one time, with the remaining next take
  idleMs: 30_000,        // I'm not sure I'm gonna be here long enough to forget about this stream.
});

export interface PollHubDeps {
  readonly clock: Clock;
  readonly host: GatewayHost;
  readonly ids: IdGenerator;
  readonly projectionVersion: string;
  readonly warnings: () => 'data_dir_permissions'[];
}

export interface PollRequest {
  readonly principal: Principal;
  readonly conn: ConnContext;
  readonly query: URLSearchParams;
  readonly streamId?: string;
  readonly lastEventId?: string;
}

interface PollStream { readonly owner: string; caughtUpAt: Seq | undefined; seenAt: EpochMs }

export class PollHub {
  readonly #deps: PollHubDeps;
  readonly #streams = new Map<string, PollStream>();
  readonly #waiting = new Set<AbortController>();
  #stopping = false;

  constructor(deps: PollHubDeps) {
    this.#deps = deps;
  }

  async poll(req: PollRequest): Promise<ApiResponse> {
    if (this.#stopping) return failure('service_unavailable', '本机服务正在停止', { details: { state: 'stopping' }, retryAfterMs: 1000 });
    const { clock, host } = this.#deps;
    const after = parseStreamAfter(req.query.get('after'), req.lastEventId ?? null);
    if (!after.ok) return failure('invalid_body', '长轮询的游标不合格', { details: { fields: after.issues.map(({ path, message }) => ({ path, message })) } });
    const wait = waitOf(req.query.get('wait'));
    if (wait === undefined) return failure('invalid_body', 'wait 要是 0 到 1500 的整数（毫秒）', { details: { fields: [{ path: 'wait', message: `0 到 ${POLL_LIMITS.maxWaitMs} 的整数` }] } });
    const head = host.head();
    if (after.value > head) return failure('cursor_ahead', '游标比执行记录的末尾还大，请重新取快照');
    const now = clock.now();
    this.#forgetIdle(now);
    const owner = ownerOf(req.principal);
    const known = req.streamId === undefined ? undefined : this.#streams.get(req.streamId);
    const frames: StreamFrame[] = [];
    let streamId = req.streamId;
    let stream = known !== undefined && known.owner === owner ? known : undefined;
    if (stream === undefined) {
      streamId = this.#deps.ids.next('stm');
      stream = { owner, caughtUpAt: head, seenAt: now };
      this.#streams.set(streamId, stream);
      frames.push(this.#hello(req, head));
    }
    stream.seenAt = now;
    const fresh = frames.length > 0;
    const events = fresh && after.value >= head ? [] : await this.#collect(after.value, wait);
    for (const event of events) frames.push({ kind: 'event', event });
    const cursor = events.at(-1)?.seq ?? after.value;
    if (stream.caughtUpAt !== undefined && cursor >= stream.caughtUpAt) {
      stream.caughtUpAt = undefined;
      frames.push({ kind: 'caught_up', seq: cursor });
    }
    if (frames.length === 0) frames.push({ kind: 'heartbeat', serverTime: clock.now(), headSeq: host.head() });
    const text = `{"frames":[${frames.map((frame) => JSON.stringify(frame)).join(',')}],"cursor":${cursor}}`;
    return jsonText(200, text, streamId === undefined || known === stream ? {} : { 'X-Stream-Id': streamId });
  }

  /** Service stopped: no new requests, no more waiting.*/
  stopAll(): void {
    this.#stopping = true;
    for (const waiting of this.#waiting) waiting.abort(new Error('本机服务正在停止'));
  }

  #hello(req: PollRequest, head: Seq): StreamFrame {
    const { principal } = req;
    return {
      kind: 'hello', protocol: STREAM_PROTOCOL, serverTime: this.#deps.clock.now(), headSeq: head, projectionVersion: this.#deps.projectionVersion,
      transport: req.conn.listener, session: principal.kind === 'desktop' ? { scope: 'desktop' } : { scope: 'device', deviceId: principal.deviceId },
      components: this.#deps.host.components(), clock: { kind: 'live' }, warnings: this.#deps.warnings(),
    };
  }

  // The first incident ends when it is done (a further round of micromissions, with the same copies); the most important event is when there is no incident.waitMs.
  async #collect(after: Seq, waitMs: number): Promise<EventEnvelope[]> {
    const events: EventEnvelope[] = [];
    const timer = new AbortController();
    this.#waiting.add(timer);
    let arrived: () => void = () => undefined;
    const first = new Promise<void>((resolve) => {
      arrived = resolve;
    });
    const off = this.#deps.host.subscribe(after, (event) => {
      if (events.length < POLL_LIMITS.maxEvents && event.seq > (events.at(-1)?.seq ?? after)) events.push(event);
      arrived();
    });
    const slept = this.#deps.clock.sleep(waitMs, timer.signal).then(undefined, (error: unknown) => {
      // Expected failure: event arrives or service stops, waiting for cancellation. The rest is re-discussed.
      if (!timer.signal.aborted) throw error;
    });
    try {
      await Promise.race([first, slept]);
      await Promise.resolve();
      return events;
    } finally {
      off();
      timer.abort();
      this.#waiting.delete(timer);
    }
  }

  #forgetIdle(now: EpochMs): void {
    for (const [id, stream] of this.#streams) if (now - stream.seenAt > POLL_LIMITS.idleMs) this.#streams.delete(id);
  }
}

function waitOf(raw: string | null): number | undefined {
  if (raw === null) return POLL_LIMITS.defaultWaitMs;
  if (!/^\d{1,4}$/.test(raw)) return undefined;
  const value = Number(raw);
  return value <= POLL_LIMITS.maxWaitMs ? value : undefined;
}

function ownerOf(principal: Principal): string {
  return principal.kind === 'desktop' ? `ssn:${principal.sessionId}` : `dev:${principal.deviceId}`;
}
