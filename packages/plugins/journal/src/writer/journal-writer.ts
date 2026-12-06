// 写入队列（01 第 6.5、6.7 节）：内置适配层里唯一的写入者，串行处理各插件交来的批次，盖章后交给 JournalStore 落盘。
// 打开时从 store.tail() 核对末尾（6.7：对不上就拒绝启动）。
// 成组提交（6.5 第 7 步）：一组在落盘时到的批次攒着，下一次一起交，每组不超过 maxGroup 条（单批更大的自成一组）。
// 不另设 10 毫秒的定时等待：等待要经 Clock.sleep（CR-08），而同一时刻只有一组在落盘，攒批的效果相同。
// 密钥检查（6.5 第 6 步）：配了 redactor 才查；拦下的批次以 secret 拒绝，同一组里另以 self 的名义写 secret.leak_blocked。
// 写入失败即停（6.5）：appendSealed 失败后，这一组和排队的批次都以 write_failed 拒绝，此后的写入立即拒绝；退出进程归调用方。
import type { AppendOptions, Clock, DraftBatch, IdGenerator, JournalStore, SecretRedactor } from '@product/contracts';
import type { EventCatalog, EventDraft, EventEnvelope, Seq, SourceRef } from '@product/protocol';
import { AppendError, asError, SecretBlocked } from './errors.js';
import { draftsOf, seal, type Cursor, type SealDeps, type WriterProjection } from './seal.js';

export interface JournalWriterOptions<S> {
  store: JournalStore;
  clock: Clock;
  ids: IdGenerator;
  catalog: EventCatalog;
  /** 插件标识 → 以哪个模块名写（01 第 2.5 节末条），由内核按装配给出。 */
  modules?: Readonly<Record<string, string>>;
  /** 服务端实时推算的规则；guard 靠它。 */
  projection?: WriterProjection<S>;
  /** 推到记录末尾那一条时的状态（读取一侧补齐后交来）；记录是空的可以不给。 */
  state?: S;
  /** 一组最多几条，默认 200（01 第 6.5 节第 7 步）。 */
  maxGroup?: number;
  /** 写不进去时调一次；本机服务在这里记日志、以 JOURNAL_WRITE_FAILED 退出。 */
  onWriteFailed?: (error: Error) => void;
  /** 密钥检查（01 第 6.5 节第 6 步）；返回 undefined 表示密钥库还没就绪。不给就不查。 */
  redactor?: () => SecretRedactor | undefined;
  /** 执行记录自己写 secret.leak_blocked 时盖的来源；给了 redactor 就必须给。 */
  self?: SourceRef;
}

export type CommitListener<S> = (events: readonly EventEnvelope[], state: S | undefined) => void;

interface Settle { resolve(events: EventEnvelope[]): void; reject(error: Error): void }
interface Pending<S> extends Settle { readonly source: SourceRef; readonly input: DraftBatch; readonly opts: AppendOptions<S> | undefined }

/** 函数批次调用之前不知道有几条，攒组时按 1 条算。 */
const sizeOf = (input: DraftBatch): number => (typeof input === 'function' ? 1 : input.length);

const DEFAULT_MAX_GROUP = 200;

/** 回调自己出错不能卡住写入队列：异步抛出，让进程和测试照样看得到。 */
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

  /** 已落盘的末尾。 */
  tail(): { seq: Seq; hash: string } {
    return { seq: this.#cursor.seq, hash: this.#cursor.hash };
  }

  /** 推到已落盘末尾的状态；没配推算规则是 undefined。 */
  state(): S | undefined {
    return this.#cursor.state;
  }

  /**
 * 一批全成或全不成。整批不写时以 JournalAppendError 拒绝（reason 见 contracts）。空批只为在队列里按最新状态跑一次 guard，不落盘。
 * drafts 是函数时，轮到它、同一组里前面的批次都已定下来（被拒的不占序号，因密钥被拒的另写的 secret.leak_blocked 占一个）再调。
*/
  appendAs(source: SourceRef, drafts: DraftBatch, opts?: AppendOptions<S>): Promise<EventEnvelope[]> {
    const failure = this.#failure;
    if (failure !== undefined) return Promise.reject(new AppendError('write_failed', `执行记录已停止写入：${failure.message}`));
    return new Promise((resolve, reject) => {
      this.#queue.push({ source, input: typeof drafts === 'function' ? drafts : [...drafts], opts, resolve, reject });
      if (!this.#draining) {
        this.#draining = true;
        void this.#drain(); // 不等：队列自己往下跑，各批的结果经各自的 Promise 交回；#drain 不抛错。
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
   * 每组落盘后同步调一次，在生产者的调用返回之前（01 第 6.5 节第 8 步：更新推算 → 推送订阅者 → 返回）。
   * events 是这一组按序号排好的事件，state 是推到最后一条的状态；返回的函数取消。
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

  /** 拦下密钥后同一组里接着写 secret.leak_blocked（不含值）；它自己写不进目录是装配错了，异步抛出。 */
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

  /** 草稿引用的大块内容里存储里有的那些（按 01 第 6.7 节的 blobRead 读零字节来认）。 */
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
