// (a) A transmission status machine (08 Section 8.4; syntax 01 Section 8.2): Disconnecting determination, avoiding reconnection, event to break, 401,429, needing re-direction;
// auto Mode to Press service.info Gives the sequence of the test transfer, sse If you can't, you can't go back to the next one. Time's only gone.ClientClock (CR-08).
import {
  DEFAULT_STREAM_TRANSPORTS, SSE_FALLBACK, type EpochMs, type LiveChannel, type Seq, type StreamFrame, type StreamId, type StreamTransport,
} from '@product/protocol';
import { unauthenticatedReason, type ApiError } from './errors.js';
import type { HttpContext } from './http.js';
import { runPoll, runSse, type TransportEnd, type TransportRun, type TransportSink } from './stream-transports.js';
import type { ConnectionState, StreamHandle } from './types.js';

/** Disconnection is determined when confiscation of any byte in seconds (08 Section 8.4 Article 2; 01 Section 8.2).*/
export const DISCONNECT_AFTER_MS = 3000;

const BACKOFF_MS: readonly number[] = [0, 250, 500, 1000, 2000, 4000];
const BACKOFF_CAP_MS = 5000;
const JITTER = 0.2;

/** I'm sorry.attempt How long before the next re-entry (08 Section 8.4 Article 3): First immediately, then 250 500 1000 2000 4,000 5000 tops; 20% less each when there is a random source.*/
/** 08 D-17:403 cannot be tried again, stop and cause no reason to see.*/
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
  /** stream.live Order: change this one.sse temporary frame subscriptions to the United Nations (Section 6.3 of 08).*/
  readonly setLive: (streamId: StreamId, channels: LiveChannel[]) => Promise<void>;
  /** auto Mode is the only mode: the transmission that the service provider is willing to provide, according to priority (in the case of the service provider)service.info.transports;selected transfers recorded in memory.
   * 08 Section 8.5 says localStorage, client Not stored, only one tentatively.ApiClient Remember.*/
  readonly auto?: { transports(): Promise<readonly StreamTransport[]>; readonly memory: { transport?: Transport } };
}

interface Auto { readonly candidates: readonly Transport[]; beats: EpochMs[]; helloTimer: number | undefined }

function known(transport: StreamTransport): transport is Transport {
  return transport === 'sse' || transport === 'poll';   // ws Wait.H-13 Conclusions and recommendations ws I'm not a fan of the story.client Not yet.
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
      // void:#begin Just wait.deps.transports () It does not throw (or gives default order if it is not taken); and it is a defect, making it an unprocessed refusal.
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

  // Try sse Five seconds, I'm not getting it.hello Back to the next one (08, section 8.5); cross the interlink.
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

  // Heart beats should be one second; successively crowded together, indicating that the middle layer is buffering sse (08 Section 8.5; threshold values are available)pending.ts It's...SSE_FALLBACK).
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

  /** Record the channels to be subscribed, repeat the links live= Take it; sse Send it as soon as it's connected.stream.live...the long-term inquiry does not support the frame (Section 8.5 of 08), only notes.*/
  async subscribeLive(channels: LiveChannel[]): Promise<void> {
    this.#live = [...channels];
    const streamId = this.#streamId;
    if (this.#transport === 'sse' && this.#run !== undefined && streamId !== undefined) await this.#deps.setLive(streamId, this.#live);
  }

  // The backstage timer was pressed and the doordogs were not always ringing, so they stopped by the last time they received the byte.resync Don't move.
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

  // Back false: This connection is not going to work.
  #frame(frame: StreamFrame): boolean {
    if (!this.#helloSeen && frame.kind !== 'hello') {
      this.#drop();   // 01 Section 8.2: hello First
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
        if (seq <= this.#after) return true;   // I repeat, throw it away.
        if (seq !== this.#after + 1) {
          this.#drop();   // Jump: Reconnect from the last consecutive serial number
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
      this.#live = [];   // No, I don't.live Repeat immediately, without retreating, without changing the state; again, without being denied (see para.D-17)
      this.#stop();
      this.#connect();
    } else if (isRefusal(end.error)) {
      this.#halt(rejectedState(end.error));
    } else {
      this.#drop(end.error.status === 429 ? end.retryAfterMs : undefined);
    }
  }

  /** Disconnected: Interrupted, state becomes disconnected by the (or 429)Retry-After I'll be back.*/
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

  /** Stop and stop reconnecting: the certificate is dead or the snapshot is taken.*/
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
