// 推送流的状态机（08 第 8.4 节；语义 01 第 8.2 节）：断开判定、退避重连、事件去重与断号、401、429、需要重新引导；
// auto 模式按 service.info 给的顺序试传输，sse 不行就退到下一种（08 第 8.5 节）。时间只经 ClientClock（CR-08）。
import {
  DEFAULT_STREAM_TRANSPORTS, SSE_FALLBACK, type EpochMs, type LiveChannel, type Seq, type StreamFrame, type StreamId, type StreamTransport,
} from '@product/protocol';
import { unauthenticatedReason, type ApiError } from './errors.js';
import type { HttpContext } from './http.js';
import { runPoll, runSse, type TransportEnd, type TransportRun, type TransportSink } from './stream-transports.js';
import type { ConnectionState, StreamHandle } from './types.js';

/** 3 秒没收到任何字节就判定断开（08 第 8.4 节第 2 条；01 第 8.2 节）。 */
export const DISCONNECT_AFTER_MS = 3000;

const BACKOFF_MS: readonly number[] = [0, 250, 500, 1000, 2000, 4000];
const BACKOFF_CAP_MS = 5000;
const JITTER = 0.2;

/** 第 attempt 次重连前等多久（08 第 8.4 节第 3 条）：第一次立即，之后 250、500、1000、2000、4000，5000 封顶；有随机源时各加减 20%。 */
/** 08 的 D-17：403 都不可重试，停下来让人看见原因，重连也没用。 */
export function isRefusal(error: ApiError): boolean {
  return error.status === 403 && !error.retryable;
}

export function rejectedState(error: ApiError): ConnectionState {
  return { kind: 'rejected', status: 403, code: error.code, message: error.message };
}

export function backoffMs(attempt: number, random: { next(): number } | undefined): number {
  const base = BACKOFF_MS[attempt - 1] ?? BACKOFF_CAP_MS;
  return base === 0 || random === undefined ? base : Math.round(base * (1 + (random.next() * 2 - 1) * JITTER));
}

export type Transport = 'sse' | 'poll';

export interface StreamDeps {
  readonly http: HttpContext;
  readonly random: { next(): number } | undefined;
  /** stream.live 命令：改这条 sse 流的临时帧订阅（08 第 6.3 节）。 */
  readonly setLive: (streamId: StreamId, channels: LiveChannel[]) => Promise<void>;
  /** auto 模式才要：服务端愿意提供的传输，按优先顺序（service.info.transports）；选定的传输记在 memory。
   *  08 第 8.5 节说记在 localStorage，client 没有存储，暂定只在同一个 ApiClient 里记住。 */
  readonly auto?: { transports(): Promise<readonly StreamTransport[]>; readonly memory: { transport?: Transport } };
}

interface Auto { readonly candidates: readonly Transport[]; beats: EpochMs[]; helloTimer: number | undefined }

function known(transport: StreamTransport): transport is Transport {
  return transport === 'sse' || transport === 'poll';   // ws 要等 H-13 的结论和 ws 依赖，client 里还没有
}

export class StreamConnection implements StreamHandle {
  readonly #deps: StreamDeps;
  readonly #frameListeners = new Set<(frame: StreamFrame) => void>();
  readonly #stateListeners = new Set<(state: ConnectionState) => void>();
  #transport: Transport = 'sse';
  #auto: Auto | undefined;
  #state: ConnectionState = { kind: 'connecting' };
  #after: Seq;
  #attempt = 0;
  #lastServerTime: EpochMs | undefined;
  #streamId: StreamId | undefined;
  #live: LiveChannel[] = [];
  #helloSeen = false;
  #closed = false;
  #run: TransportRun | undefined;
  #generation = 0;
  #watchdog: number | undefined;
  #bytesAt: EpochMs = 0;
  #retry: number | undefined;

  constructor(deps: StreamDeps, after: Seq, transport: Transport | 'auto') {
    this.#deps = deps;
    this.#after = after;
    if (transport !== 'auto') {
      this.#transport = transport;
      this.#connect();
    } else {
      // void：#begin 只等 deps.transports()，它不抛（取不到就给默认顺序）；抛了就是缺陷，让它成为未处理的拒绝。
      void this.#begin();
    }
  }

  async #begin(): Promise<void> {
    const source = this.#deps.auto;
    if (source === undefined) throw new Error('auto 模式要 StreamDeps.auto');
    const offered = (await source.transports()).filter(known);
    if (this.#closed) return;
    const candidates = offered.length > 0 ? offered : DEFAULT_STREAM_TRANSPORTS.filter(known);
    const remembered = source.memory.transport;
    const from = remembered === undefined ? 0 : Math.max(0, candidates.indexOf(remembered));
    this.#auto = { candidates: candidates.slice(from), beats: [], helloTimer: undefined };
    this.#transport = this.#auto.candidates[0] ?? 'sse';
    this.#watchHello();
    this.#connect();
  }

  // 试 sse 时 5 秒没收到 hello 就退到下一种（08 第 8.5 节）；跨过其间的重连一起算。
  #watchHello(): void {
    const auto = this.#auto;
    if (auto === undefined || this.#transport !== 'sse' || this.#next() === undefined) return;
    auto.helloTimer = this.#deps.http.clock.setTimeout(() => this.#fallBack(), SSE_FALLBACK.helloTimeoutMs);
  }

  #next(): Transport | undefined {
    const candidates = this.#auto?.candidates ?? [];
    return candidates[candidates.indexOf(this.#transport) + 1];
  }

  #fallBack(): void {
    const auto = this.#auto;
    const next = this.#next();
    if (auto === undefined || next === undefined || this.#closed) return;
    if (auto.helloTimer !== undefined) this.#deps.http.clock.clearTimeout(auto.helloTimer);
    if (this.#retry !== undefined) this.#deps.http.clock.clearTimeout(this.#retry);
    auto.helloTimer = undefined;
    auto.beats = [];
    this.#remember(next);
    this.#stop();
    this.#transport = next;
    this.#streamId = undefined;
    this.#watchHello();
    this.#connect();
  }

  #remember(transport: Transport): void {
    const memory = this.#deps.auto?.memory;
    if (memory !== undefined) memory.transport = transport;
  }

  // 心跳本该 1 秒一个；连续几个挤在一起到，说明中间层在缓冲 sse（08 第 8.5 节；阈值见 pending.ts 的 SSE_FALLBACK）。
  #buffered(): boolean {
    const auto = this.#auto;
    if (auto === undefined || this.#transport !== 'sse' || this.#next() === undefined) return false;
    const now = this.#deps.http.clock.now();
    const last = auto.beats.at(-1);
    if (last !== undefined && now - last >= SSE_FALLBACK.burstGapMs) auto.beats = [];
    auto.beats.push(now);
    return auto.beats.length >= SSE_FALLBACK.burstHeartbeats;
  }

  state(): ConnectionState {
    return this.#state;
  }

  onState(fn: (state: ConnectionState) => void): () => void {
    this.#stateListeners.add(fn);
    return () => {
      this.#stateListeners.delete(fn);
    };
  }

  onFrame(fn: (frame: StreamFrame) => void): () => void {
    this.#frameListeners.add(fn);
    return () => {
      this.#frameListeners.delete(fn);
    };
  }

  /** 记下要订阅的频道，重连时经 live= 带上；sse 连着时立刻发 stream.live。长轮询不支持临时帧（08 第 8.5 节），只记下。 */
  async subscribeLive(channels: LiveChannel[]): Promise<void> {
    this.#live = [...channels];
    const streamId = this.#streamId;
    if (this.#transport === 'sse' && this.#run !== undefined && streamId !== undefined) await this.#deps.setLive(streamId, this.#live);
  }

  // 后台时定时器会被压住，看门狗不一定按时响，所以按最后收到字节的时间自己算。停下了（401、403、resync）就不动。
  wake(): void {
    if (this.#closed) return;
    const { clock } = this.#deps.http;
    if (this.#run !== undefined) {
      if (clock.now() - this.#bytesAt < DISCONNECT_AFTER_MS) return;
      this.#drop();
    }
    if (this.#retry === undefined) return;
    clock.clearTimeout(this.#retry);
    this.#retry = undefined;
    this.#connect();
  }

  close(): void {
    this.#closed = true;
    this.#stop();
    if (this.#retry !== undefined) this.#deps.http.clock.clearTimeout(this.#retry);
    if (this.#auto?.helloTimer !== undefined) this.#deps.http.clock.clearTimeout(this.#auto.helloTimer);
    this.#frameListeners.clear();
    this.#stateListeners.clear();
  }

  #connect(): void {
    this.#generation += 1;
    const generation = this.#generation;
    const current = (): boolean => generation === this.#generation && !this.#closed;
    this.#helloSeen = false;
    if (this.#transport === 'sse') this.#streamId = undefined;
    this.#arm();
    const cursor = { after: () => this.#after, streamId: () => this.#streamId, live: () => this.#live };
    const sink: TransportSink = {
      bytes: () => {
        if (current()) this.#arm();
      },
      frame: (frame) => current() && this.#frame(frame),
      streamId: (streamId) => {
        if (current()) this.#streamId = streamId;
      },
      end: (end) => {
        if (current()) this.#end(end);
      },
    };
    this.#run = (this.#transport === 'sse' ? runSse : runPoll)(this.#deps.http, cursor, sink);
  }

  #arm(): void {
    const { clock } = this.#deps.http;
    this.#bytesAt = clock.now();
    if (this.#watchdog !== undefined) clock.clearTimeout(this.#watchdog);
    this.#watchdog = clock.setTimeout(() => {
      this.#watchdog = undefined;
      this.#drop();
    }, DISCONNECT_AFTER_MS);
  }

  // 回 false：这条连接不要了（已经断开或停下）。
  #frame(frame: StreamFrame): boolean {
    if (!this.#helloSeen && frame.kind !== 'hello') {
      this.#drop();   // 01 第 8.2 节：hello 最先
      return false;
    }
    switch (frame.kind) {
      case 'hello':
        this.#helloSeen = true;
        this.#lastServerTime = frame.serverTime;
        if (this.#auto !== undefined) {
          if (this.#auto.helloTimer !== undefined) this.#deps.http.clock.clearTimeout(this.#auto.helloTimer);
          this.#auto.helloTimer = undefined;
          this.#remember(this.#transport);
        }
        this.#setState({ kind: 'catching_up', from: this.#after });
        break;
      case 'event': {
        const { seq, ts } = frame.event;
        if (seq <= this.#after) return true;   // 重复的丢掉
        if (seq !== this.#after + 1) {
          this.#drop();   // 跳号：从最后一个连续的序号重连
          return false;
        }
        this.#after = seq;
        this.#lastServerTime = Math.max(this.#lastServerTime ?? ts, ts);
        break;
      }
      case 'caught_up':
        this.#attempt = 0;
        this.#setState({ kind: 'live' });
        break;
      case 'heartbeat':
        this.#lastServerTime = frame.serverTime;
        if (this.#buffered()) {
          this.#fallBack();
          return false;
        }
        break;
      case 'resync':
        this.#emit(frame);
        this.#halt({ kind: 'resyncing', reason: frame.reason });
        return false;
      case 'live':
        break;
    }
    this.#emit(frame);
    return this.#run !== undefined && !this.#closed;
  }

  #end(end: TransportEnd): void {
    if (end.kind !== 'rejected') {
      this.#drop();
    } else if (end.error.status === 401) {
      this.#halt({ kind: 'unauthorized', reason: unauthenticatedReason(end.error) });
    } else if (end.error.code === 'cursor_ahead') {
      this.#halt({ kind: 'resyncing', reason: 'cursor_ahead' });
    } else if (end.error.code === 'phone_images_disabled' && this.#live.length > 0) {
      this.#live = [];   // 不带 live 立刻再连一次，不退避、不改状态；再被拒才停（D-17）
      this.#stop();
      this.#connect();
    } else if (isRefusal(end.error)) {
      this.#halt(rejectedState(end.error));
    } else {
      this.#drop(end.error.status === 429 ? end.retryAfterMs : undefined);
    }
  }

  /** 判定断开：停掉连接，状态变成 disconnected，按退避（或 429 的 Retry-After）再连。 */
  #drop(delayMs?: number): void {
    this.#stop();
    if (this.#closed) return;
    const { clock } = this.#deps.http;
    this.#attempt += 1;
    const since = this.#state.kind === 'disconnected' ? this.#state.since : clock.now();
    const lastFrameAt = this.#lastServerTime;
    this.#setState(lastFrameAt === undefined ? { kind: 'disconnected', since, attempt: this.#attempt } : { kind: 'disconnected', since, lastFrameAt, attempt: this.#attempt });
    this.#retry = clock.setTimeout(() => {
      this.#retry = undefined;
      this.#connect();
    }, delayMs ?? backoffMs(this.#attempt, this.#deps.random));
  }

  /** 停下且不再重连：凭据失效，或要重新取快照。 */
  #halt(state: ConnectionState): void {
    this.#stop();
    this.#setState(state);
  }

  #stop(): void {
    this.#generation += 1;
    this.#run?.stop();
    this.#run = undefined;
    if (this.#watchdog !== undefined) this.#deps.http.clock.clearTimeout(this.#watchdog);
    this.#watchdog = undefined;
  }

  #setState(state: ConnectionState): void {
    this.#state = state;
    for (const listener of [...this.#stateListeners]) listener(state);
  }

  #emit(frame: StreamFrame): void {
    for (const listener of [...this.#frameListeners]) listener(frame);
  }
}
