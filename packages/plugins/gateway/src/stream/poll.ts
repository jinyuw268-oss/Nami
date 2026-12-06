// 长轮询（08 第 8.5 节 poll，退路一）：每个请求是普通请求，体是 { frames, cursor }，帧的语义与 SSE 相同。
// 第一次请求没带 X-Stream-Id：回 hello 并在响应头给流标识；之后带上它，没有事件时最多等 wait 毫秒，回一个 heartbeat。
// 不支持临时帧。“流”只是一条记下 caught_up 进度的记录，过了 idleMs 没人来就忘掉，再来按新的一条处理（重新给 hello）。
import type { Clock, ConnContext, IdGenerator, Principal } from '@product/contracts';
import { parseStreamAfter, STREAM_PROTOCOL, type EpochMs, type EventEnvelope, type Seq, type StreamFrame } from '@product/protocol';
import type { GatewayHost } from '../host.js';
import { failure, jsonText, type ApiResponse } from '../http/respond.js';

export const POLL_LIMITS = Object.freeze({
  defaultWaitMs: 1000,   // 8.5：wait 默认 1000、最大 1500
  maxWaitMs: 1500,
  maxEvents: 1000,       // 暂定：一次最多带多少个事件帧，余下的下一次取
  idleMs: 30_000,        // 暂定：多久没来就忘掉这条流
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

  /** 服务停止：不再接新请求，等着的立刻回。 */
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

  // 第一个事件到了就收尾（再让一轮微任务，同一批补发的一起带上）；没有事件时最多等 waitMs。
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
      // 预期失败：事件先到了或服务在停，等待被取消。其余重新抛出。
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
