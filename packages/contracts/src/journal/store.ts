// 记录存储与本机适配层（01 第 6.7 节）、保存策略与管理入口（01 第 6.6 节）。
// JournalStore 是可远程的一半（02 第 5.3 节 R1 至 R5），第三方担任执行记录时只实现它；JournalCore 只给内核；JournalAdmin 只给本机接口的桌面会话路由。
// 保存策略 RetentionPolicy 在 protocol（journal.retention_changed 的数据，P1-06），这里引用。
import type { ActorRef, BlobRef, ConfirmedVia, EventEnvelope, RetentionPolicy, Seq, SourceRef, TaskId } from '@product/protocol';
import type { AppendOptions, DraftBatch, Journal } from './journal.js';

/** 只存、读已经编号、盖章、算好哈希的事件和大块内容。注释里的时长是每个方法的超时，及能不能取消。 */
export interface JournalStore {
  /** 整批写入，一批全成或全不成；seq 必须紧接末尾、哈希必须接上。10 秒，不可取消。 */
  appendSealed(events: EventEnvelope[]): Promise<{ seq: Seq; hash: string }>;
  /** 按序号升序，最多 limit 条。10 秒，可取消。 */
  readRange(q: { afterSeq: Seq; untilSeq?: Seq; limit: number }): Promise<EventEnvelope[]>;
  /** 最后一条的序号和哈希，空记录为 { seq: 0, hash: '' }。2 秒，可取消。 */
  tail(): Promise<{ seq: Seq; hash: string }>;
  /** 大块内容按块存取，块是 base64 字符串，每块不超过 1 MB。5 秒。 */
  blobBegin(mime: string): Promise<{ uploadId: string }>;
  /** 10 秒，可取消。 */
  blobChunk(uploadId: string, chunk: string): Promise<void>;
  /** 10 秒，不可取消。 */
  blobCommit(uploadId: string): Promise<BlobRef>;
  /** 10 秒，可取消。 */
  blobRead(ref: BlobRef, offset: number, length: number): Promise<string | { purged: true }>;
}

/** 只给内核：盖章写入口；清空全部历史（在写入队列里再核一次“没有进行中的根任务”）。 */
export type JournalCore<S = unknown> = Journal<S> & {
  /** drafts 可以是函数，语义同 Journal.append（DraftBatch）。 */
  appendAs(source: SourceRef, drafts: DraftBatch, opts?: AppendOptions<S>): Promise<EventEnvelope[]>;
  clearAll(req: { actor: ActorRef; confirmedVia: ConfirmedVia }): Promise<{ ok: true; removedSegments: number } | { ok: false; reason: 'root_tasks_running' }>;
};

/** 只给本机接口的桌面会话路由。actor 是这次命令的发起者（带 commandId，01 第 2.1 节）。 */
export interface JournalAdmin {
  /** 写 journal.retention_changed。 */
  setRetention(policy: RetentionPolicy, actor: ActorRef): Promise<void>;
  /** 清理这个根任务引用的大块内容，每份写一条 blob.purged（reason=user）。 */
  purgeRootTask(rootTaskId: TaskId, actor: ActorRef): Promise<{ purged: number }>;
  /** 立即返回；写完后写 journal.exported（01 第 9.3 节）。 */
  exportJournal(
    req: { fromSeq?: Seq; toSeq?: Seq; rootTaskIds?: TaskId[]; include: { screenshots: boolean; fileBackups: boolean } },
    actor: ActorRef,
  ): Promise<{ exportId: string }>;
}
