// MemoryJournal (11 Section 4.4,7.1): Journal, JournalCore, JournalStore The memory double.T3a Use; example of a group of contracts running with built-in execution records (in journal-contract.ts).
// 01 S. 6.5: Serial; stamp (seq, id, ts, hash); third-party sources changed to external;checking by directory (producing module by modules Recognition;
// guard Based on latest calculations; updated calculations after submission, to push the subscriber to append returns. Key check etc.SecretRedactor The contract is consolidated and then taken over.
// hold, release, failNext Time to create a "stop and finish" between the decision and the beginning of the race.
import type {
  AppendOptions, Clock, DraftBatch, IdGenerator, JournalAppendError, JournalCore, JournalRejectReason, JournalStore, ReadQuery,
} from '@product/contracts';
import {
  eventDraft, type ActorRef, type BlobRef, type ConfirmedVia, type EventCatalog, type EventDraft, type EventEnvelope, type EventType, type Seq,
  type Snapshot, type SourceRef,
} from '@product/protocol';
import { tryChainHash } from './hash-chain.js';
import { MemoryBlobs } from './memory-blobs.js';

/** Deduced rules: projection Package createProjection The object given fits this shape.*/
export interface MemoryProjection<S> { readonly projectionVersion: string; initial(): S; apply(state: S, event: EventEnvelope): S }

export interface MemoryJournalOptions<S> {
  clock: Clock;
  ids: IdGenerator;
  /** Give it to it, and not just look at the shape of the draft.*/
  catalog?: EventCatalog;
  /** service-end real-time extrapolation;no-time view (), snapshot (), guard It's not working.*/
  projection?: MemoryProjection<S>;
  /** append () Source of the cover; the path to the entry of the plugin, which is obtained through the kernel, is separate.appendAs. */
  source?: SourceRef;
  /** Plugin identification → Written in the name of which module (01 § 2.5 at the end of the section). Not in the table: builtin.The name.test.Name, third party, plugin.*/
  modules?: Readonly<Record<string, string>>;
}

const DEFAULT_SOURCE: SourceRef = { plugin: 'test.memory-journal', version: '0.0.0' };

class AppendError extends Error implements JournalAppendError {
  override readonly name = 'JournalAppendError';
  readonly reason: JournalRejectReason;

  constructor(reason: JournalRejectReason, message: string) {
    super(message);
    this.reason = reason;
  }
}

interface Batch<S> {
  readonly source: SourceRef;
  readonly input: DraftBatch;
  readonly opts: AppendOptions<S> | undefined;
  resolve(events: EventEnvelope[]): void;
  reject(error: Error): void;
}

interface Hold<S> { readonly match: (draft: EventDraft) => boolean; readonly reached: () => void; held?: Batch<S> }
interface Subscriber { cursor: Seq; active: boolean; readonly sink: (e: EventEnvelope) => void }

const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));
const firstPart = (pluginId: string): string => pluginId.slice(0, pluginId.indexOf('.'));

function matches(event: EventEnvelope, q: ReadQuery): boolean {
  if (q.afterSeq !== undefined && event.seq <= q.afterSeq) return false;
  if (q.untilSeq !== undefined && event.seq > q.untilSeq) return false;
  if (q.rootTaskId !== undefined && event.scope.rootTaskId !== q.rootTaskId) return false;
  if (q.agentId !== undefined && event.scope.agentId !== q.agentId) return false;
  if (q.corr !== undefined && event.corr !== q.corr) return false;
  if (q.types !== undefined && !q.types.includes(event.type)) return false;
  return q.commandId === undefined || (event.actor.kind === 'user' && event.actor.commandId === q.commandId);
}

export class MemoryJournal<S = unknown> implements JournalCore<S>, JournalStore {
  readonly blobs = new MemoryBlobs();
  readonly #clock: Clock;
  readonly #ids: IdGenerator;
  readonly #catalog: EventCatalog | undefined;
  readonly #projection: MemoryProjection<S> | undefined;
  readonly #source: SourceRef;
  readonly #modules: Readonly<Record<string, string>>;
  readonly #events: EventEnvelope[] = [];
  readonly #subscribers = new Set<Subscriber>();
  #state: S | undefined;
  #lastTs = 0;
  #queue: Promise<void> = Promise.resolve();
  #hold: Hold<S> | undefined;
  #failure: Error | undefined;

  constructor(opts: MemoryJournalOptions<S>) {
    this.#clock = opts.clock;
    this.#ids = opts.ids;
    this.#catalog = opts.catalog;
    this.#projection = opts.projection;
    this.#source = opts.source ?? DEFAULT_SOURCE;
    this.#modules = opts.modules ?? {};
    this.#state = opts.projection?.initial();
  }

  // ---- Journal and JournalCore ----

  append(drafts: DraftBatch, opts?: AppendOptions<S>): Promise<EventEnvelope[]> {
    return this.appendAs(this.#source, drafts, opts);
  }

  /** drafts Is a function: this is the first time the batch is in the turn guard Again.firstSeq = head+1 sync once.*/
  appendAs(source: SourceRef, drafts: DraftBatch, opts?: AppendOptions<S>): Promise<EventEnvelope[]> {
    return new Promise((resolve, reject) => {
      const batch: Batch<S> = { source, input: typeof drafts === 'function' ? drafts : [...drafts], opts, resolve, reject };
      this.#enqueue(() => this.#process(batch, false));
    });
  }

  async *read(q: ReadQuery): AsyncGenerator<EventEnvelope> {
    let count = 0;
    for (const event of this.#events.slice()) {
      if (q.limit !== undefined && count >= q.limit) return;
      if (!matches(event, q)) continue;
      count += 1;
      yield event;
    }
  }

  async get(seqs: Seq[]): Promise<EventEnvelope[]> {
    return [...new Set(seqs)].sort((a, b) => a - b).flatMap((seq) => {
      const event = this.#events[seq - 1];
      return event === undefined ? [] : [event];
    });
  }

  head(): Seq {
    return this.#events.length;
  }

  view(): Readonly<S> {
    return this.#current();
  }

  async snapshot(at?: Seq): Promise<Snapshot> {
    const projection = this.#needProjection();
    const atSeq = at ?? this.head();
    if (!Number.isSafeInteger(atSeq) || atSeq < 0 || atSeq > this.head()) throw new RangeError(`快照的序号要在 0 到 ${this.head()} 之间，收到 ${atSeq}`);
    let state = projection.initial();
    for (const event of this.#events.slice(0, atSeq)) state = projection.apply(state, event);
    return { atSeq, projectionVersion: projection.projectionVersion, state };
  }

  subscribe(afterSeq: Seq, sink: (e: EventEnvelope) => void): () => void {
    const subscriber: Subscriber = { cursor: afterSeq, active: true, sink };
    this.#subscribers.add(subscriber);
    queueMicrotask(() => this.#flush(subscriber));
    return () => {
      subscriber.active = false;
      this.#subscribers.delete(subscriber);
    };
  }

  // TODO (P1-07-1: The whole history must be emptied by a segment and a checkpoint (01 Section 6.6), and the call is error.
  async clearAll(req: { actor: ActorRef; confirmedVia: ConfirmedVia }): Promise<{ ok: true; removedSegments: number } | { ok: false; reason: 'root_tasks_running' }> {
    void req;
    throw new Error('MemoryJournal 还不支持清空全部历史（01 第 6.6 节；未结条目 P1-07-1）');
  }

  // - Fault injection (Section 7.1) -

  /**
   * Next batch of written cards with matching drafts before submission, other written as usual; returned Promise It's done when it's stuck. Only one at the same time.
   * Batch of the draft function matches the draft given by function; when release is made by the status and serial number of the time guard Start again, and the function is re-tuned.
   */
  hold(match: EventType | ((draft: EventDraft) => boolean)): Promise<void> {
    if (this.#hold !== undefined) throw new Error('已经有一个 hold 在等或卡着，先 release');
    const test = typeof match === 'string' ? (draft: EventDraft): boolean => draft.type === match : match;
    return new Promise((resolve) => {
      this.#hold = { match: test, reached: resolve };
    });
  }

  /** Let go of the stuck ones.guard I'll do it again. I'm not getting stuck yet.hold. */
  release(): void {
    const hold = this.#hold;
    if (hold === undefined) throw new Error('没有要放开的 hold');
    this.#hold = undefined;
    const held = hold.held;
    if (held !== undefined) this.#enqueue(() => this.#process(held, true));
  }

  /** Next writing failed (%1)write_failed Nothing.*/
  failNext(error: Error): void {
    this.#failure = error;
  }

  // ---- JournalStore (01 § 6.7) -

  appendSealed(events: EventEnvelope[]): Promise<{ seq: Seq; hash: string }> {
    return new Promise((resolve, reject) => {
      this.#enqueue(() => {
        try {
          let prev = this.#events.at(-1)?.hash ?? '';
          let seq = this.head();
          for (const event of events) {
            if (event.seq !== seq + 1) throw new Error(`appendSealed：序号要紧接末尾 ${seq}，收到 ${event.seq}`);
            if (event.hash !== tryChainHash(prev, event)) throw new Error(`appendSealed：第 ${event.seq} 条的哈希接不上`);
            prev = event.hash;
            seq = event.seq;
          }
          this.#accept(events);
          resolve(this.#tail());
        } catch (error) {
          reject(asError(error));
        }
      });
    });
  }

  async readRange(q: { afterSeq: Seq; untilSeq?: Seq; limit: number }): Promise<EventEnvelope[]> {
    return this.#events.filter((e) => e.seq > q.afterSeq && (q.untilSeq === undefined || e.seq <= q.untilSeq)).slice(0, q.limit);
  }

  async tail(): Promise<{ seq: Seq; hash: string }> {
    return this.#tail();
  }

  async blobBegin(mime: string): Promise<{ uploadId: string }> {
    return this.blobs.begin(mime);
  }

  async blobChunk(uploadId: string, chunk: string): Promise<void> {
    this.blobs.chunk(uploadId, chunk);
  }

  async blobCommit(uploadId: string): Promise<BlobRef> {
    return this.blobs.commit(uploadId);
  }

  async blobRead(ref: BlobRef, offset: number, length: number): Promise<string | { purged: true }> {
    return this.blobs.read(ref, offset, length);
  }

  // _ Internal _

  #enqueue(task: () => void): void {
    this.#queue = this.#queue.then(task);
  }

  #process(batch: Batch<S>, released: boolean): void {
    try {
      const failure = this.#failure;
      if (failure !== undefined) {
        this.#failure = undefined;
        batch.reject(new AppendError('write_failed', failure.message));
        return;
      }
      const ready = this.#draftsOf(batch);
      if (ready instanceof AppendError) {
        batch.reject(ready);
        return;
      }
      const hold = this.#hold;
      if (!released && hold !== undefined && hold.held === undefined && ready.drafts.some(hold.match)) {
        hold.held = batch;
        hold.reached();
        return;
      }
      const sealed = this.#seal(batch.source, ready.drafts, ready.opts);
      if (sealed instanceof AppendError) batch.reject(sealed);
      else {
        this.#accept(sealed);
        batch.resolve(sealed);
      }
    } catch (error) {
      batch.reject(asError(error));
    }
  }

  /** return of arrays as they are; function first guard (no no-motion) ♪ Synchronize again, throw the wrong, not the array, return Promise Press both invalid Reject.*/
  #draftsOf(batch: Batch<S>): { drafts: readonly EventDraft[]; opts: AppendOptions<S> | undefined } | AppendError {
    const input = batch.input;
    if (typeof input !== 'function') return { drafts: input, opts: batch.opts };
    const rejected = this.#judge(batch.opts);
    if (rejected !== undefined) return rejected;
    let out: unknown;
    try {
      out = input(this.head() + 1);
    } catch (thrown) {
      return new AppendError('invalid', `草稿函数出错：${asError(thrown).message}`);
    }
    if (Array.isArray(out)) return { drafts: [...out], opts: undefined };
    if (out instanceof Promise) {
      const error = new AppendError('invalid', '函数必须是同步的：草稿函数不能写成 async、不能返回 Promise');
      // Written async The function could fail: hang on to this mistake to the caller, not turn it into an unaccepted refusal.
      void out.catch((thrown: unknown) => {
        error.cause = thrown;
      });
      return error;
    }
    return new AppendError('invalid', '草稿函数要返回草稿数组');
  }

  #judge(opts: AppendOptions<S> | undefined): AppendError | undefined {
    const guard = opts?.guard;
    if (guard === undefined) return undefined;
    const verdict = guard(this.#current());
    return verdict === true ? undefined : new AppendError('guard', verdict.reject);
  }

  /** Check, sentence.guard stamped;defeating return AppendError Nothing.*/
  #seal(source: SourceRef, batchDrafts: readonly EventDraft[], opts: AppendOptions<S> | undefined): EventEnvelope[] | AppendError {
    const trusted = source.plugin.startsWith('builtin.') || source.plugin.startsWith('test.');
    const module = this.#modules[source.plugin] ?? (trusted ? source.plugin.slice(firstPart(source.plugin).length + 1) : source.plugin);
    const drafts = batchDrafts.map((draft): EventDraft => (trusted ? draft : { ...draft, provenance: 'external' }));
    for (const [i, draft] of drafts.entries()) {
      const seq = this.head() + 1 + i;
      const checked = this.#catalog === undefined ? eventDraft.check(draft) : this.#catalog.checkDraft(draft, module);
      if (!checked.ok) return new AppendError('invalid', `第 ${i + 1} 条：${checked.issues.map((issue) => `${issue.path} ${issue.message}`).join('；')}`);
      if (draft.cause !== undefined && draft.cause >= seq) return new AppendError('invalid', `第 ${i + 1} 条：cause 要小于本条的序号 ${seq}（01 第 2.5 节）`);
      const missing = (draft.blobs ?? []).find((ref) => !this.blobs.has(ref.hash));
      if (missing !== undefined) return new AppendError('invalid', `第 ${i + 1} 条：引用的大块内容不存在（01 第 6.4 节）`);
    }
    const rejected = this.#judge(opts);
    if (rejected !== undefined) return rejected;
    const sealed: EventEnvelope[] = [];
    let prev = this.#events.at(-1)?.hash ?? '';
    let ts = this.#lastTs;
    for (const [i, draft] of drafts.entries()) {
      ts = Math.max(ts, this.#clock.now());
      const body: Omit<EventEnvelope, 'hash'> = {
        seq: this.head() + 1 + i, id: this.#ids.next('evt'), ts, type: draft.type, v: draft.v ?? this.#catalog?.get(draft.type)?.v ?? 1,
        provenance: draft.provenance, source, actor: draft.actor, scope: draft.scope, data: draft.data,
        ...(draft.corr === undefined ? {} : { corr: draft.corr }),
        ...(draft.cause === undefined ? {} : { cause: draft.cause }),
        ...(draft.blobs === undefined ? {} : { blobs: draft.blobs }),
        ...(draft.via === undefined ? {} : { via: draft.via }),
      };
      const hash = tryChainHash(prev, body);
      if (hash === undefined) return new AppendError('invalid', `第 ${i + 1} 条：有写不进 JSON 的值（01 第 6.3 节）`);
      sealed.push({ ...body, hash });
      prev = hash;
    }
    return sealed;
  }

  /** After the drop: Update the extrapolation and then push the subscriber.*/
  #accept(events: readonly EventEnvelope[]): void {
    for (const event of events) {
      this.#events.push(event);
      this.#lastTs = Math.max(this.#lastTs, event.ts);
      if (this.#projection !== undefined && this.#state !== undefined) this.#state = this.#projection.apply(this.#state, event);
    }
    for (const subscriber of this.#subscribers) this.#flush(subscriber);
  }

  #flush(subscriber: Subscriber): void {
    while (subscriber.active && subscriber.cursor < this.#events.length) {
      const event = this.#events[subscriber.cursor];
      subscriber.cursor += 1;
      if (event === undefined) continue;
      try {
        subscriber.sink(event);
      } catch (error) {
        // The subscriber's own error does not affect writing: step out, and the test fails.
        queueMicrotask(() => {
          throw asError(error);
        });
      }
    }
  }

  #tail(): { seq: Seq; hash: string } {
    return { seq: this.head(), hash: this.#events.at(-1)?.hash ?? '' };
  }

  #needProjection(): MemoryProjection<S> {
    if (this.#projection === undefined) throw new Error('MemoryJournal 没配推算规则（projection），view()、snapshot()、guard 都用不了');
    return this.#projection;
  }

  #current(): S {
    this.#needProjection();
    if (this.#state === undefined) throw new Error('MemoryJournal 的推算状态没有初值');
    return this.#state;
  }
}
