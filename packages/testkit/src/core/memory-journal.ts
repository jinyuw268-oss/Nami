// MemoryJournal（11 第 4.4、7.1 节）：Journal、JournalCore、JournalStore 的内存替身，T3a 用；与内置执行记录跑同一组契约用例（journal-contract.ts）。
// 一次写入照 01 第 6.5 节：串行处理；盖章（seq、id、ts、hash）；第三方来源改成 external；按目录校验（产生模块按 modules 认）；
// guard 按最新推算同步判断；提交后依次更新推算、推送订阅者、让 append 返回。密钥检查等 SecretRedactor 的契约合并后再接。
// hold、release、failNext 造出“停止与完成赛跑”“判定与开始之间”“写入失败”这类时机（11 第 7.1、7.2 节）。
import type {
  AppendOptions, Clock, DraftBatch, IdGenerator, JournalAppendError, JournalCore, JournalRejectReason, JournalStore, ReadQuery,
} from '@product/contracts';
import {
  eventDraft, type ActorRef, type BlobRef, type ConfirmedVia, type EventCatalog, type EventDraft, type EventEnvelope, type EventType, type Seq,
  type Snapshot, type SourceRef,
} from '@product/protocol';
import { tryChainHash } from './hash-chain.js';
import { MemoryBlobs } from './memory-blobs.js';

/** 推算规则：projection 包 createProjection 给出的对象就合这个形状。 */
export interface MemoryProjection<S> { readonly projectionVersion: string; initial(): S; apply(state: S, event: EventEnvelope): S }

export interface MemoryJournalOptions<S> {
  clock: Clock;
  ids: IdGenerator;
  /** 给了就按它校验（01 第 2.5 节）；不给只查草稿的形状。 */
  catalog?: EventCatalog;
  /** 服务端实时推算；不给时 view()、snapshot()、guard 都用不了。 */
  projection?: MemoryProjection<S>;
  /** append() 盖的来源；插件经内核拿到的写入口各盖各的，那条路用 appendAs。 */
  source?: SourceRef;
  /** 插件标识 → 以哪个模块名写（01 第 2.5 节末条）。不在表里的：builtin.<名字>、test.<名字> 取名字，第三方取插件标识。 */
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

  // ---- Journal 与 JournalCore ----

  append(drafts: DraftBatch, opts?: AppendOptions<S>): Promise<EventEnvelope[]> {
    return this.appendAs(this.#source, drafts, opts);
  }

  /** drafts 是函数时：轮到这一批时先判 guard，再以 firstSeq = head + 1 同步调一次。 */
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

  // TODO(P1-07-1)：清空全部历史要先有分段与检查点（01 第 6.6 节），调用即抛错。
  async clearAll(req: { actor: ActorRef; confirmedVia: ConfirmedVia }): Promise<{ ok: true; removedSegments: number } | { ok: false; reason: 'root_tasks_running' }> {
    void req;
    throw new Error('MemoryJournal 还不支持清空全部历史（01 第 6.6 节；未结条目 P1-07-1）');
  }

  // ---- 故障注入（11 第 7.1 节） ----

  /**
   * 下一批含匹配草稿的写入卡在提交前，别的写入照常；返回的 Promise 在卡住时完成。同时只能有一个。
   * 草稿函数的批次按函数给出的草稿匹配；放开时按那时的状态和序号从 guard 起重来，函数再调一次。
   */
  hold(match: EventType | ((draft: EventDraft) => boolean)): Promise<void> {
    if (this.#hold !== undefined) throw new Error('已经有一个 hold 在等或卡着，先 release');
    const test = typeof match === 'string' ? (draft: EventDraft): boolean => draft.type === match : match;
    return new Promise((resolve) => {
      this.#hold = { match: test, reached: resolve };
    });
  }

  /** 放开卡住的那批（按放开时的状态重新判 guard 再提交）；还没卡到的，撤掉这次 hold。 */
  release(): void {
    const hold = this.#hold;
    if (hold === undefined) throw new Error('没有要放开的 hold');
    this.#hold = undefined;
    const held = hold.held;
    if (held !== undefined) this.#enqueue(() => this.#process(held, true));
  }

  /** 下一次写入失败（write_failed），什么都不写。 */
  failNext(error: Error): void {
    this.#failure = error;
  }

  // ---- JournalStore（01 第 6.7 节） ----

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

  // ---- 内部 ----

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

  /** 数组原样交回；函数先判 guard（不成立不调），再同步调一次，抛错、不是数组、返回 Promise 都按 invalid 拒绝。 */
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
      // 写成 async 的函数后来自己也可能失败：挂到交给调用方的这个错误上，不让它变成没人接的拒绝。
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

  /** 校验、判 guard、盖章；不合格返回 AppendError，什么都不写。 */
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

  /** 落盘之后：先更新推算，再推送订阅者。 */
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
        // 订阅者自己出错不影响写入：异步抛出，让测试照样失败。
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
