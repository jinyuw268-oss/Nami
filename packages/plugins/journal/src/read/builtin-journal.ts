// 内置执行记录 builtin.journal 对其余插件的完整入口（01 第 6.5、6.7 节）：写入经 writer/ 的 JournalWriter，读、推算、快照、订阅在这里。
// 第三方担任者只实现 JournalStore；这里的一切都不依赖它判断对错。
// clearAll 现在只做队列里的那一次核对；开新分段、删旧分段要先有分段与检查点（01 第 6.6 节，P1-08-1）。
import type { AppendOptions, Clock, DraftBatch, IdGenerator, JournalCore, JournalStore, ReadQuery, SecretRedactor } from '@product/contracts';
import type { ActorRef, ConfirmedVia, EventCatalog, EventEnvelope, Seq, Snapshot, SourceRef } from '@product/protocol';
import { StoreBlobs } from '../writer/blobs.js';
import { AppendError } from '../writer/errors.js';
import { JournalWriter } from '../writer/journal-writer.js';
import type { WriterProjection } from '../writer/seal.js';
import { stateAt, type SnapshotStore } from './catch-up.js';
import { readPages } from './pages.js';
import { Subscriptions } from './subscriptions.js';

const DEFAULT_SNAPSHOT_EVERY = 1000;

export interface BuiltinJournalOptions<S> {
  store: JournalStore;
  clock: Clock;
  ids: IdGenerator;
  catalog: EventCatalog;
  /** 插件标识 → 以哪个模块名写（01 第 2.5 节末条），由内核按装配给出。 */
  modules?: Readonly<Record<string, string>>;
  /** 服务端实时推算的规则（projection 包 createProjection 给出的对象）。 */
  projection: WriterProjection<S>;
  /** append() 盖的来源；各插件拿到的入口由内核各自绑定（02 第 5.4 节），内核自己用 appendAs。 */
  source: SourceRef;
  /** 大块内容的暂存目录（数据目录的 blobs/staging/）。 */
  stagingDir: string;
  maxGroup?: number;
  /** 内存里留最近几条给订阅补发，默认 1000。 */
  recentLimit?: number;
  /** 推算快照存哪（derived.db）；不给就每次从头推算。 */
  snapshots?: SnapshotStore<S>;
  /** 每多推多少条存一份快照，默认 1000。 */
  snapshotEvery?: number;
  /** 写不进去时调一次；本机服务在这里记日志、以 JOURNAL_WRITE_FAILED 退出（01 第 6.5 节）。 */
  onWriteFailed?: (error: Error) => void;
  /** 密钥检查（01 第 6.5 节第 6 步）和文字类大块内容的 blob 出口（6.4）；返回 undefined 表示密钥库还没就绪，这时不受理。不给就不查。 */
  redactor?: () => SecretRedactor | undefined;
  /** clearAll 用：这个状态下有没有进行中的根任务（01 第 6.7 节）。不给就不能清空全部历史。 */
  rootTasksRunning?: (state: Readonly<S>) => boolean;
}

function matches(event: EventEnvelope, q: ReadQuery): boolean {
  if (q.rootTaskId !== undefined && event.scope.rootTaskId !== q.rootTaskId) return false;
  if (q.agentId !== undefined && event.scope.agentId !== q.agentId) return false;
  if (q.corr !== undefined && event.corr !== q.corr) return false;
  if (q.types !== undefined && !q.types.includes(event.type)) return false;
  return q.commandId === undefined || (event.actor.kind === 'user' && event.actor.commandId === q.commandId);
}

export class BuiltinJournal<S> implements JournalCore<S> {
  readonly blobs: StoreBlobs;
  readonly #store: JournalStore;
  readonly #writer: JournalWriter<S>;
  readonly #source: SourceRef;
  readonly #subscriptions: Subscriptions;
  readonly #projection: WriterProjection<S>;
  readonly #snapshots: SnapshotStore<S> | undefined;
  readonly #snapshotEvery: number;
  readonly #rootTasksRunning: ((state: Readonly<S>) => boolean) | undefined;
  #lastSaved: Seq;

  constructor(store: JournalStore, writer: JournalWriter<S>, opts: BuiltinJournalOptions<S>) {
    this.#store = store;
    this.#writer = writer;
    this.#source = opts.source;
    this.#projection = opts.projection;
    this.#snapshots = opts.snapshots;
    this.#snapshotEvery = opts.snapshotEvery ?? DEFAULT_SNAPSHOT_EVERY;
    this.#rootTasksRunning = opts.rootTasksRunning;
    if (!Number.isSafeInteger(this.#snapshotEvery) || this.#snapshotEvery < 1) throw new RangeError(`snapshotEvery 要是正整数，收到 ${this.#snapshotEvery}`);
    this.#lastSaved = writer.tail().seq;
    this.blobs = new StoreBlobs(store, { stagingDir: opts.stagingDir, ...(opts.redactor === undefined ? {} : { redactor: opts.redactor }) });
    this.#subscriptions = new Subscriptions(store, () => this.head(), opts.recentLimit);
    writer.onCommitted((events, state) => {
      if (state !== undefined && this.head() - this.#lastSaved >= this.#snapshotEvery) this.#save(state);
      this.#subscriptions.committed(events);
    });
  }

  /** at 不给就是末尾；从不超过 at 的已存快照（没有就从头）推到 at（01 第 7.5 节第 6 条）。 */
  async snapshot(at?: Seq): Promise<Snapshot> {
    const head = this.head();
    const atSeq = at ?? head;
    if (!Number.isSafeInteger(atSeq) || atSeq < 0 || atSeq > head) throw new RangeError(`快照的序号要在 0 到 ${head} 之间，收到 ${atSeq}`);
    const { projectionVersion } = this.#projection;
    if (atSeq === head) return { atSeq, projectionVersion, state: this.view() };
    return { atSeq, projectionVersion, state: (await stateAt(this.#store, this.#projection, this.#snapshots, atSeq)).state };
  }

  /** 推到末尾的状态存进 derived.db。 */
  #save(state: S): void {
    const atSeq = this.head();
    this.#lastSaved = atSeq;
    this.#snapshots?.cache.saveSnapshot({ atSeq, projectionVersion: this.#projection.projectionVersion, state });
  }

  /** 重启补齐后调：补齐时推过事件就在末尾存一份。 */
  saveAfterCatchUp(replayed: number): void {
    if (replayed > 0) this.#save(this.view());
  }

  /** 推送永远在落盘之后；返回的函数取消订阅。 */
  subscribe(afterSeq: Seq, sink: (e: EventEnvelope) => void): () => void {
    return this.#subscriptions.subscribe(afterSeq, sink);
  }

  append(drafts: DraftBatch, opts?: AppendOptions<S>): Promise<EventEnvelope[]> {
    return this.#writer.appendAs(this.#source, drafts, opts);
  }

  appendAs(source: SourceRef, drafts: DraftBatch, opts?: AppendOptions<S>): Promise<EventEnvelope[]> {
    return this.#writer.appendAs(source, drafts, opts);
  }

  /** 在写入队列里按最新状态再核一次“没有进行中的根任务”（01 第 6.7 节）；不成立就什么都不做。 */
  async clearAll(_req: { actor: ActorRef; confirmedVia: ConfirmedVia }): Promise<{ ok: true; removedSegments: number } | { ok: false; reason: 'root_tasks_running' }> {
    const running = this.#rootTasksRunning;
    if (running === undefined) throw new Error('没配“有没有进行中的根任务”的判法，不能清空全部历史');
    try {
      await this.#writer.appendAs(this.#source, [], { guard: (state) => (running(state) ? { reject: 'root_tasks_running' } : true) });
    } catch (error) {
      if (error instanceof AppendError && error.reason === 'guard') return { ok: false, reason: 'root_tasks_running' };
      throw error;
    }
    // TODO(P1-08-1) 开新分段（segment_opened、checkpoint）、删旧分段（segment_removed 带 confirmedVia）、清理不再引用的大块内容（01 第 6.6 节）。
    throw new Error('清空全部历史要先有分段与检查点（01 第 6.6 节），阶段 9 之前随分段轮换实现');
  }

  async *read(q: ReadQuery): AsyncGenerator<EventEnvelope> {
    const until = Math.min(q.untilSeq ?? Number.MAX_SAFE_INTEGER, this.head());
    let count = 0;
    for await (const event of readPages(this.#store, q.afterSeq ?? 0, until)) {
      if (q.limit !== undefined && count >= q.limit) return;
      if (!matches(event, q)) continue;
      count += 1;
      yield event;
    }
  }

  async get(seqs: Seq[]): Promise<EventEnvelope[]> {
    const head = this.head();
    const wanted = [...new Set(seqs)].filter((seq) => Number.isSafeInteger(seq) && seq >= 1 && seq <= head).sort((a, b) => a - b);
    const found: EventEnvelope[] = [];
    for (const seq of wanted) found.push(...(await this.#store.readRange({ afterSeq: seq - 1, untilSeq: seq, limit: 1 })));
    return found;
  }

  head(): Seq {
    return this.#writer.tail().seq;
  }

  view(): Readonly<S> {
    const state = this.#writer.state();
    if (state === undefined) throw new Error('执行记录没有推算状态');
    return state;
  }
}

export async function openBuiltinJournal<S>(opts: BuiltinJournalOptions<S>): Promise<BuiltinJournal<S>> {
  const tail = await opts.store.tail();
  const { state, replayed } = await stateAt(opts.store, opts.projection, opts.snapshots, tail.seq);
  const writer = await JournalWriter.open({
    store: opts.store, clock: opts.clock, ids: opts.ids, catalog: opts.catalog, projection: opts.projection, state,
    ...(opts.modules === undefined ? {} : { modules: opts.modules }),
    ...(opts.maxGroup === undefined ? {} : { maxGroup: opts.maxGroup }),
    ...(opts.onWriteFailed === undefined ? {} : { onWriteFailed: opts.onWriteFailed }),
    ...(opts.redactor === undefined ? {} : { redactor: opts.redactor, self: opts.source }),
  });
  const journal = new BuiltinJournal(opts.store, writer, opts);
  await journal.blobs.clearLeftovers();
  journal.saveAfterCatchUp(replayed);
  return journal;
}
