// Writing queue (01 Section 6.5, 6.7): the only writer in the inner fitting layer, processing batches of the plugins, stamped and handed over to the JournalStore Set the wheel.
// Open from store.tail () Check the end (6.7: Refusal to start if not matched).
// Submission in group (6.5 Step 7): a group of batches arriving on the landing wheel is saved and next delivered together, not exceeding each group maxGroup Article (a single, larger group).
// No additional 10 ms of scheduled waiting: waiting to pass Clock.sleep (CR-08 And at the same time, only one group is on the drop, and the savings are the same.
// Key check (6.5 Step 6: Match redactor- I'm just checking it; the batch stopped by secret Refuse. In the same group, separate.self In the name of the secret.leak_blocked.
// Writing failure stops (6.5): appendSealed After failure, this group and the queues are divided by write_failed Rejected, and subsequent writings refused immediately; the exit process reverted to the party that called it.
import type { AppendOptions, Clock, DraftBatch, IdGenerator, JournalStore, SecretRedactor } from '@product/contracts';
import type { EventCatalog, EventDraft, EventEnvelope, Seq, SourceRef } from '@product/protocol';
import { AppendError, asError, SecretBlocked } from './errors.js';
import { draftsOf, seal, type Cursor, type SealDeps, type WriterProjection } from './seal.js';

export interface JournalWriterOptions<S> {
  store: JournalStore;
  clock: Clock;
  ids: IdGenerator;
  catalog: EventCatalog;
  /** Plugin identification → Written in the name of which module (01 § 2.5 at the end of section) given by kernel by assembly.*/
  modules?: Readonly<Record<string, string>>;
  /** (a) Rules for real-time calculation of the service end; guard- Oh, shit.*/
  projection?: WriterProjection<S>;
  /** The status of the one that was pushed to the end of the record (read the side and hand it over); the record is empty and can't be given.*/
  state?: S;
  /** A group of up to a few, default 200 (01 Section 6.5 step 7)*/
  maxGroup?: number;
  /** Make it once when you can't get in; this machine service is here to log in, so...JOURNAL_WRITE_FAILED Quit.*/
  onWriteFailed?: (error: Error) => void;
  /** Key check (01 Section 6.5 step 6); return undefined It means the key library is not ready. No.*/
  redactor?: () => SecretRedactor | undefined;
  /** Execute the record to write yourself secret.leak_blocked The source of the timecap; redactor You have to.*/
  self?: SourceRef;
}

export type CommitListener<S> = (events: readonly EventEnvelope[], state: S | undefined) => void;

interface Settle { resolve(events: EventEnvelope[]): void; reject(error: Error): void }
interface Pending<S> extends Settle { readonly source: SourceRef; readonly input: DraftBatch; readonly opts: AppendOptions<S> | undefined }

/** The function calls in batches without knowing how many before they are called. Press 1 when you save them.*/
const sizeOf = (input: DraftBatch): number => (typeof input === 'function' ? 1 : input.length);

const DEFAULT_MAX_GROUP = 200;

/** Retrieve your own mistakes cannot hold up the writing queue: step out, so the process and the test can be seen.*/
function rethrowLater(thrown: unknown): void {
  queueMicrotask(() => {
    throw asError(thrown);
  });
}

export class JournalWriter<S = unknown> {
  readonly #store: JournalStore;
  readonly #deps: SealDeps<S>;
  readonly #queue: Pending<S>[] = [];
  readonly #listeners = new Set<{ readonly listener: CommitListener<S> }>();
  readonly #maxGroup: number;
  readonly #onWriteFailed: ((error: Error) => void) | undefined;
  readonly #self: SourceRef | undefined;
  #cursor: Cursor<S>;
  #draining = false;
  #failure: Error | undefined;

  private constructor(store: JournalStore, deps: SealDeps<S>, cursor: Cursor<S>, opts: JournalWriterOptions<S>) {
    this.#store = store;
    this.#deps = deps;
    this.#cursor = cursor;
    this.#maxGroup = opts.maxGroup ?? DEFAULT_MAX_GROUP;
    this.#onWriteFailed = opts.onWriteFailed;
    this.#self = opts.self;
    if (opts.redactor !== undefined && opts.self === undefined) throw new Error('配了密钥检查就要给 self：拦下密钥时以它的名义写 secret.leak_blocked');
    if (!Number.isSafeInteger(this.#maxGroup) || this.#maxGroup < 1) throw new RangeError(`maxGroup 要是正整数，收到 ${this.#maxGroup}`);
  }

  static async open<S>(opts: JournalWriterOptions<S>): Promise<JournalWriter<S>> {
    const tail = await opts.store.tail();
    let ts = 0;
    if (tail.seq > 0) {
      const [last] = await opts.store.readRange({ afterSeq: tail.seq - 1, limit: 1 });
      if (last?.seq !== tail.seq || last.hash !== tail.hash) throw new Error(`记录的末尾对不上：tail() 说第 ${tail.seq} 条，读到的不是它或哈希不同，拒绝启动（01 第 6.7 节）`);
      ts = last.ts;
      if (opts.projection !== undefined && opts.state === undefined) throw new Error(`记录已有 ${tail.seq} 条，要交来推到末尾时的推算状态`);
    }
    const state = opts.state ?? opts.projection?.initial();
    const deps: SealDeps<S> = {
      catalog: opts.catalog, modules: opts.modules ?? {}, clock: opts.clock, ids: opts.ids, projection: opts.projection,
      ...(opts.redactor === undefined ? {} : { redactor: opts.redactor }),
    };
    return new JournalWriter(opts.store, deps, { seq: tail.seq, hash: tail.hash, ts, state }, opts);
  }

  /** End of the set.*/
  tail(): { seq: Seq; hash: string } {
    return { seq: this.#cursor.seq, hash: this.#cursor.hash };
  }

  /** Push to the bottom of the drop; no extrapolation rule is undefined. */
  state(): S | undefined {
    return this.#cursor.state;
  }

  /**
 * All or nothing.JournalAppendError Reject reason See contracts The empty batch runs only once in line for the latest status.guard No drop.
 * drafts It's a function, and it's its turn, and the batches in front of the same group have been set.secret.leak_blocked One more.
*/
  appendAs(source: SourceRef, drafts: DraftBatch, opts?: AppendOptions<S>): Promise<EventEnvelope[]> {
    const failure = this.#failure;
    if (failure !== undefined) return Promise.reject(new AppendError('write_failed', `执行记录已停止写入：${failure.message}`));
    return new Promise((resolve, reject) => {
      this.#queue.push({ source, input: typeof drafts === 'function' ? drafts : [...drafts], opts, resolve, reject });
      if (!this.#draining) {
        this.#draining = true;
        void this.#drain(); // The results of the different batches are the same.Promise Return;#drain No mistake.
      }
    });
  }

  async #drain(): Promise<void> {
    while (this.#queue.length > 0 && this.#failure === undefined) {
      const group = this.#takeGroup();
      const accepted: { batch: Settle; events: EventEnvelope[] }[] = [];
      let cursor = this.#cursor;
      for (const batch of group) {
        try {
          const ready = draftsOf(this.#deps, cursor, batch.input, batch.opts);
          if (ready instanceof AppendError) {
            batch.reject(ready);
            continue;
          }
          const exists = await this.#blobsExist(ready.drafts);
          const sealed = seal(this.#deps, cursor, { source: batch.source, ...ready }, (hash) => exists.has(hash));
          if (sealed instanceof AppendError) {
            batch.reject(sealed);
            if (sealed instanceof SecretBlocked) cursor = this.#leak(cursor, sealed, accepted);
          } else {
            accepted.push({ batch, events: sealed.events });
            cursor = sealed.cursor;
          }
        } catch (error) {
          batch.reject(asError(error));
        }
      }
      const events = accepted.flatMap((item) => item.events);
      if (events.length === 0) {
        for (const item of accepted) item.batch.resolve([]);
        continue;
      }
      try {
        await this.#store.appendSealed(events);
      } catch (error) {
        this.#halt(asError(error), accepted.map((item) => item.batch));
        break;
      }
      this.#cursor = cursor;
      this.#notify(events);
      for (const item of accepted) item.batch.resolve(item.events);
    }
    this.#draining = false;
  }

  /**
   * Synchronizes each group once before the producer's call returns (01 Section 6.5 8 Step: Update the extrapolation → Send the subscriber back).
   * events The event was scheduled in order of serial number.state is pushed to the last state; returned function cancelled.
   */
  onCommitted(listener: CommitListener<S>): () => void {
    const entry = { listener };
    this.#listeners.add(entry);
    return () => {
      this.#listeners.delete(entry);
    };
  }

  #notify(events: readonly EventEnvelope[]): void {
    for (const { listener } of [...this.#listeners]) {
      try {
        listener(events, this.#cursor.state);
      } catch (thrown) {
        rethrowLater(thrown);
      }
    }
  }

  /** Then you stop the key and you write in the same group.secret.leak_blocked It's not worth it; it can't write in the directory itself. It's wrong. It's a walk.*/
  #leak(cursor: Cursor<S>, blocked: SecretBlocked, accepted: { batch: Settle; events: EventEnvelope[] }[]): Cursor<S> {
    const source = this.#self;
    if (source === undefined) return cursor;
    const drafts: EventDraft[] = blocked.blocked.map((b) => ({
      type: 'secret.leak_blocked', provenance: 'observed', actor: { kind: 'system', module: 'journal' }, scope: b.scope, data: b.data,
    }));
    const sealed = seal(this.#deps, cursor, { source, drafts, opts: undefined }, () => false);
    if (sealed instanceof AppendError) {
      rethrowLater(new Error(`secret.leak_blocked 写不进去：${sealed.message}`));
      return cursor;
    }
    accepted.push({ batch: { resolve: () => undefined, reject: rethrowLater }, events: sealed.events });
    return sealed.cursor;
  }

  #takeGroup(): Pending<S>[] {
    const group: Pending<S>[] = [];
    let count = 0;
    for (let next = this.#queue[0]; next !== undefined; next = this.#queue[0]) {
      if (group.length > 0 && count + sizeOf(next.input) > this.#maxGroup) break;
      this.#queue.shift();
      group.push(next);
      count += sizeOf(next.input);
    }
    return group;
  }

  #halt(error: Error, inFlight: readonly Settle[]): void {
    this.#failure = error;
    const rejected = new AppendError('write_failed', `写不进执行记录：${error.message}`);
    for (const batch of [...inFlight, ...this.#queue.splice(0)]) batch.reject(rejected);
    try {
      this.#onWriteFailed?.(error);
    } catch (thrown) {
      rethrowLater(thrown);
    }
  }

  /** The contents of the large sections quoted in the draft are stored in the storage (in § 6.7, 01).blobRead) Read the zero bytes.*/
  async #blobsExist(drafts: readonly EventDraft[]): Promise<Set<string>> {
    const found = new Set<string>();
    for (const ref of drafts.flatMap((draft) => draft.blobs ?? [])) {
      if (found.has(ref.hash)) continue;
      const read = await this.#store.blobRead(ref, 0, 0);
      if (typeof read === 'string') found.add(ref.hash);
    }
    return found;
  }
}
