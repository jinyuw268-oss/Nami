// Internalised execution record builtin.journal Full access to the remaining plugins (Section 6.5, 6.7): written by writer/It's...JournalWriter Read, calculate, snapshot, subscribe here.
// Third-party actors only JournalStore- Everything here is not based on it.
// clearAll Now only one check in the queue; new subparagraphs, with the deletion of the old subparagraphs, should be preceded by subparagraphs and checkpoints (Section 6.6, section 61).P1-08-1).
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
  /** Plugin identification → Written in the name of which module (01 § 2.5 at the end of section) given by kernel by assembly.*/
  modules?: Readonly<Record<string, string>>;
  /** Rules for real-time calculation of service (projection Package createProjection- Give me the object.*/
  projection: WriterProjection<S>;
  /** append () Source of the cover; entry points for each plugin are bound by the core (02 Section 5.4) and the core is for its own use appendAs. */
  source: SourceRef;
  /** Open-ended directory of large pieces (data directories)blobs/staging/). */
  stagingDir: string;
  maxGroup?: number;
  /** Saves the latest ones for subscriptions and supplements in memory, default 1000*/
  recentLimit?: number;
  /** The QuickScreen is a good idea.derived.db- I'll start from scratch.*/
  snapshots?: SnapshotStore<S>;
  /** One snapshot of every extra push, default 1000.*/
  snapshotEvery?: number;
  /** Make it once when you can't get in; this machine service is here to log in, so...JOURNAL_WRITE_FAILED Withdrawal (Section 6.5.01).*/
  onWriteFailed?: (error: Error) => void;
  /** Key check (01 Section 6.5 6 moves) and large block content of text class blob Exports (6.4); returns undefined It means the key library is not ready, and it's not admissible at this time.*/
  redactor?: () => SecretRedactor | undefined;
  /** clearAll Use: Is there an ongoing mission in this state?*/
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

  /** at Not giving is the end; never exceeding at The photo is already stored.at (01 Section 7.5 Article 6)*/
  async snapshot(at?: Seq): Promise<Snapshot> {
    const head = this.head();
    const atSeq = at ?? head;
    if (!Number.isSafeInteger(atSeq) || atSeq < 0 || atSeq > head) throw new RangeError(`快照的序号要在 0 到 ${head} 之间，收到 ${atSeq}`);
    const { projectionVersion } = this.#projection;
    if (atSeq === head) return { atSeq, projectionVersion, state: this.view() };
    return { atSeq, projectionVersion, state: (await stateAt(this.#store, this.#projection, this.#snapshots, atSeq)).state };
  }

  /** Plugin to end status derived.db. */
  #save(state: S): void {
    const atSeq = this.head();
    this.#lastSaved = atSeq;
    this.#snapshots?.cache.saveSnapshot({ atSeq, projectionVersion: this.#projection.projectionVersion, state });
  }

  /** Restart the patch: save one at the end when the patch is completed.*/
  saveAfterCatchUp(replayed: number): void {
    if (replayed > 0) this.#save(this.view());
  }

  /** Push always after the drop; returned function cancels subscription.*/
  subscribe(afterSeq: Seq, sink: (e: EventEnvelope) => void): () => void {
    return this.#subscriptions.subscribe(afterSeq, sink);
  }

  append(drafts: DraftBatch, opts?: AppendOptions<S>): Promise<EventEnvelope[]> {
    return this.#writer.appendAs(this.#source, drafts, opts);
  }

  appendAs(source: SourceRef, drafts: DraftBatch, opts?: AppendOptions<S>): Promise<EventEnvelope[]> {
    return this.#writer.appendAs(source, drafts, opts);
  }

  /** Re-check the "unin progress" in the writing line at the latest (01 sect. 6.7); do nothing if you are not in order.*/
  async clearAll(_req: { actor: ActorRef; confirmedVia: ConfirmedVia }): Promise<{ ok: true; removedSegments: number } | { ok: false; reason: 'root_tasks_running' }> {
    const running = this.#rootTasksRunning;
    if (running === undefined) throw new Error('没配“有没有进行中的根任务”的判法，不能清空全部历史');
    try {
      await this.#writer.appendAs(this.#source, [], { guard: (state) => (running(state) ? { reject: 'root_tasks_running' } : true) });
    } catch (error) {
      if (error instanceof AppendError && error.reason === 'guard') return { ok: false, reason: 'root_tasks_running' };
      throw error;
    }
    // TODO (P1-08-1 New subparagraph ( )segment_opened, checkpoint) delete the old subparagraph (segment_removed- Yeah.confirmedVia), clean up large pieces not quoted (01 Section 6.6).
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
