// 一条推送流（08 第 8.3 节第 1 至 6 步和第 8 步）：hello、补发、caught_up、实时推、心跳、背压、凭据复查、停止时发完排队的帧。
// 不认识 HTTP：帧编码成 SSE 文本交给 FrameWriter，监听器把它接到响应上。临时帧（第 5 步）还没做。
import type { Clock } from '@product/contracts';
import { encodeSseFrame, encodeSsePrime, encodeSseRetry, type EventEnvelope, type Seq, type StreamFrame } from '@product/protocol';
import type { GatewayHost } from '../host.js';

export const STREAM_FLOW = Object.freeze({ heartbeatMs: 1000, maxQueuedEvents: 10_000, maxQueuedBytes: 8 * 1024 * 1024 });

/** write 返回 false 表示写缓冲满了（同 node 的 Writable），满了之后的帧排队，等 onDrain 再写；onClose 是对方断开。 */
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
  /** 凭据还有效吗（设备被吊销、会话被结束、局域网被关都是否）。每次醒来都查。 */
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

  /** 写开头、订阅、跑心跳；流结束时兑现结束原因。 */
  run(): Promise<StreamEnd> {
    const { clock, host, after, hello, primeBytes } = this.#setup;
    const headSeq = host.head();
    this.#writer.onClose(() => this.#hungUp());
    this.#raw(encodeSseRetry() + (primeBytes > 0 ? encodeSsePrime(primeBytes) : ''));
    this.#send({ kind: 'hello', ...hello, serverTime: clock.now(), headSeq, components: host.components() });
    if (after >= headSeq) this.#caughtUp(after);
    else this.#caughtUpAt = headSeq;
    this.#unsubscribe = host.subscribe(after, (event) => this.#onEvent(event));
    if (this.#end === undefined) void this.#heartbeats();   // 心跳循环自己收尾，不抛错；结束原因经 #ended 交出
    return this.#ended;
  }

  /** 'stopping' 时还有排队的帧就先发完再关写端（第 8 步）；超过宽限期由监听器强制断开。其余原因马上关。 */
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
        // 预期失败：流已关闭，等待被取消。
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
