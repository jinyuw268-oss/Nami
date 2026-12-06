// One push stream (08 Section 8.3 1 to 6 and 8 steps): hello- To the post.caught_up Real time push, heartbeat, back pressure, review, and then stop with the queue frame.
// No, I don't.HTTP: Frame Encoding SSE Text to be handed over FrameWriter The wires put it on the response. The frame is still open.
import type { Clock } from '@product/contracts';
import { encodeSseFrame, encodeSsePrime, encodeSseRetry, type EventEnvelope, type Seq, type StreamFrame } from '@product/protocol';
import type { GatewayHost } from '../host.js';

export const STREAM_FLOW = Object.freeze({ heartbeatMs: 1000, maxQueuedEvents: 10_000, maxQueuedBytes: 8 * 1024 * 1024 });

/** write Back false It means it's buffered.node It's...Writable♪ Waiting in line after full frame ♪onDrain Rewriting; onClose It's the other side that broke.*/
export interface FrameWriter {
  write(text: string): boolean;
  onDrain(fn: () => void): void;
  onClose(fn: () => void): void;
  end(): void;
}

export type StreamEnd = 'client_closed' | 'too_far_behind' | 'credentials' | 'stopping';

type Hello = Omit<Extract<StreamFrame, { kind: 'hello' }>, 'kind' | 'serverTime' | 'headSeq' | 'components'>;

export interface EventStreamSetup {
  readonly clock: Clock;
  readonly host: GatewayHost;
  readonly after: Seq;
  readonly hello: Hello;
  readonly primeBytes: number;
  /** Is the evidence still valid? Every time I wake up, I'll check.*/
  readonly recheck: () => boolean;
}

export class EventStream {
  readonly #setup: EventStreamSetup;
  readonly #writer: FrameWriter;
  readonly #stop = new AbortController();
  readonly #queue: string[] = [];
  #queuedBytes = 0;
  #queuedEvents = 0;
  #blocked = false;
  #lastSeq: Seq;
  #caughtUpAt: Seq | undefined;
  #lastFrameAt = 0;
  #end: StreamEnd | undefined;
  #draining = false;
  #unsubscribe: (() => void) | undefined;
  readonly #ended: Promise<StreamEnd>;
  #resolveEnded: (end: StreamEnd) => void = () => undefined;

  constructor(setup: EventStreamSetup, writer: FrameWriter) {
    this.#setup = setup;
    this.#writer = writer;
    this.#lastSeq = setup.after;
    this.#ended = new Promise((resolve) => {
      this.#resolveEnded = resolve;
    });
  }

  /** Write the beginning, subscribe, run the heart; cash the end of the flow.*/
  run(): Promise<StreamEnd> {
    const { clock, host, after, hello, primeBytes } = this.#setup;
    const headSeq = host.head();
    this.#writer.onClose(() => this.#hungUp());
    this.#raw(encodeSseRetry() + (primeBytes > 0 ? encodeSsePrime(primeBytes) : ''));
    this.#send({ kind: 'hello', ...hello, serverTime: clock.now(), headSeq, components: host.components() });
    if (after >= headSeq) this.#caughtUp(after);
    else this.#caughtUpAt = headSeq;
    this.#unsubscribe = host.subscribe(after, (event) => this.#onEvent(event));
    if (this.#end === undefined) void this.#heartbeats();   // Heart cycle ends itself, without error; end cause#ended Hand it over.
    return this.#ended;
  }

  /** 'stopping' There are queue frames to be fired before the writing ends (step 8); the wire is disconnected beyond the grace period. The rest is closed immediately.*/
  close(end: StreamEnd): void {
    if (this.#end !== undefined) return;
    this.#end = end;
    this.#stop.abort(new Error(`推送流结束：${end}`));
    this.#unsubscribe?.();
    if (end === 'stopping' && this.#queue.length > 0) this.#draining = true;
    else this.#finish();
    this.#resolveEnded(end);
  }

  #hungUp(): void {
    if (this.#draining) this.#finish();
    else this.close('client_closed');
  }

  #finish(): void {
    this.#draining = false;
    this.#queue.length = 0;
    this.#writer.end();
  }

  #onEvent(event: EventEnvelope): void {
    if (this.#end !== undefined || event.seq <= this.#lastSeq) return;
    this.#lastSeq = event.seq;
    this.#send({ kind: 'event', event });
    if (this.#caughtUpAt !== undefined && event.seq >= this.#caughtUpAt) this.#caughtUp(event.seq);
  }

  #caughtUp(seq: Seq): void {
    this.#caughtUpAt = undefined;
    this.#send({ kind: 'caught_up', seq });
  }

  async #heartbeats(): Promise<void> {
    const { clock, host, recheck } = this.#setup;
    while (this.#end === undefined) {
      try {
        await clock.sleep(Math.max(1, this.#lastFrameAt + STREAM_FLOW.heartbeatMs - clock.now()), this.#stop.signal);
      } catch {
        // Expected failure: flow closed, awaiting cancellation.
        return;
      }
      if (!recheck()) {
        this.close('credentials');
        return;
      }
      if (clock.now() - this.#lastFrameAt >= STREAM_FLOW.heartbeatMs) this.#send({ kind: 'heartbeat', serverTime: clock.now(), headSeq: host.head() });
    }
  }

  #send(frame: StreamFrame): void {
    if (this.#end !== undefined) return;
    this.#lastFrameAt = this.#setup.clock.now();
    const text = encodeSseFrame(frame);
    if (!this.#blocked) {
      this.#raw(text);
      return;
    }
    this.#queue.push(text);
    this.#queuedBytes += Buffer.byteLength(text);
    if (frame.kind === 'event') this.#queuedEvents += 1;
    if (this.#queuedEvents > STREAM_FLOW.maxQueuedEvents || this.#queuedBytes > STREAM_FLOW.maxQueuedBytes) {
      this.#queue.length = 0;
      this.#writer.write(encodeSseFrame({ kind: 'resync', reason: 'too_far_behind' }));
      this.close('too_far_behind');
    }
  }

  #raw(text: string): void {
    if (this.#writer.write(text)) return;
    this.#blocked = true;
    this.#writer.onDrain(() => this.#flush());
  }

  #flush(): void {
    this.#blocked = false;
    while ((this.#end === undefined || this.#draining) && !this.#blocked) {
      const text = this.#queue.shift();
      if (text === undefined) break;
      this.#queuedBytes -= Buffer.byteLength(text);
      if (text.startsWith('id: ')) this.#queuedEvents -= 1;
      this.#raw(text);
    }
    if (this.#draining && this.#queue.length === 0) this.#finish();
  }
}
