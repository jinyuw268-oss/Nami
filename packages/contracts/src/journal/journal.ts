// 执行记录（01 第 6.5 节）：各插件经 ctx.slot('journal') 拿到的写入、读取、订阅、实时推算、快照与大块内容的入口。
// 插件拿到的 append 已绑定自己的 source（02 第 5.4 节）；盖章、校验、前提检查、密钥检查、成组提交都在执行记录里做。
import type { AgentId, BlobRef, CommandId, EventDraft, EventEnvelope, EventType, Seq, Snapshot, TaskId } from '@product/protocol';

/**
 * 前提检查：在写入队列里、按最新状态同步判断；不满足则整批放弃。
 * S 是服务端实时推算的状态（01 第 7.2 节的 WorldState）。它在 projection 包里，contracts 只依赖 protocol（00 第 7.2 节），
 * 所以写成类型参数（暂定，缺口报架构师）：插件按 Journal<WorldState> 使用。
 */
export interface AppendOptions<S = unknown> {
  guard?: (state: Readonly<S>) => true | { reject: string };
}

/**
 * 一批草稿：数组，或给出数组的函数。同一批里后面的事件要在 cause 或数据里的序号字段（如 assignment.created.trigger）
 * 指向前面的事件时用函数：轮到这一批、它前面的各批都已定下来时，执行记录在写入队列里同步调用它一次；
 * firstSeq 是这一批第一条将得到的序号，第 i 条（从 0 起）得到 firstSeq + i。
 * 顺序：guard → 调函数 → 按目录校验 → 密钥检查 → 写入；guard 不成立就不调。这一批没写成，那些数作废，调用方不得留着用。
 * 函数必须是同步的，不做任何写入和等待；抛错、返回的不是数组、返回 Promise，都整批按 invalid 拒绝。
 * 只在进程内可用：第三方插件跨进程的写入口只收数组。
*/
// TODO(P1-08-2)：第三方插件跨进程的写入口要拒收函数、只收数组；那一层现在还没有。
export type DraftBatch = EventDraft[] | ((firstSeq: Seq) => EventDraft[]);

export interface ReadQuery {
  afterSeq?: Seq;
  untilSeq?: Seq;
  rootTaskId?: TaskId;
  agentId?: AgentId;
  corr?: string;
  types?: EventType[];
  commandId?: CommandId;
  limit?: number;
}

/** 大块内容（01 第 6.4 节）：先写 staging、边写边算 sha256，落盘后改名；同样的内容自动去重。文本类内容过 SecretRedactor 的 blob 出口。 */
export interface BlobStore {
  /**
 * copy：按原样存（文件备份、文件副本、你给的附件），一个字节不改；命中已保存的密钥只在返回的 BlobRef 上标 containsSecret（01 第 6.4 节）。
 * name：显示文件名，原样记进 BlobRef.name；库不清洗，清洗在 08 上传和 06 落盘两处做（SR-89）。
*/
  put(data: Uint8Array | AsyncIterable<Uint8Array>, mime: string, opts?: { copy?: true; name?: string }): Promise<BlobRef>;
  /**
 * 给辅助程序、浏览器直接写：先拿到暂存文件的路径，写完再 commit；不要了就 discard，删掉暂存文件、不提交（01 第 6.4 节）。
 * opts.name 同 put。discard 重复调用不出错。
*/
  stage(): Promise<{ path: string; commit(mime: string, opts?: { name?: string }): Promise<BlobRef>; discard(): Promise<void> }>;
  /** 按保存策略清理过的返回 { purged: true }（01 第 6.6 节）。 */
  open(ref: BlobRef): Promise<AsyncIterable<Uint8Array> | { purged: true }>;
}

/** append 整批被放弃或拒绝的原因：guard 前提不成立、按目录校验不合格、命中已保存的密钥、写不进去（01 第 2.5、6.5 节）。 */
export type JournalRejectReason = 'guard' | 'invalid' | 'secret' | 'write_failed';

/**
 * append 整批不写时，返回的 Promise 以这样的错误拒绝；message 是 guard 给的原因或校验问题。
 * 01 只写了“整批拒绝、错误返回给生产者”，签名又是 Promise<EventEnvelope[]>，所以形状暂定（缺口报架构师）。
 */
export interface JournalAppendError extends Error {
  readonly name: 'JournalAppendError';
  readonly reason: JournalRejectReason;
}

export interface Journal<S = unknown> {
  /** 一批全成或全不成；目录里 durable 的类型，生产者等它返回后才去做对应的事（01 第 6.5 节）。drafts 可以是函数，见 DraftBatch。 */
  append(drafts: DraftBatch, opts?: AppendOptions<S>): Promise<EventEnvelope[]>;
  /** 按序号升序。 */
  read(q: ReadQuery): AsyncIterable<EventEnvelope>;
  /** 取依据的事件。 */
  get(seqs: Seq[]): Promise<EventEnvelope[]>;
  head(): Seq;
  /** 服务端实时推算（01 第 7.2 节）。 */
  view(): Readonly<S>;
  /** 给界面引导用（01 第 8.1 节；Snapshot 的外层由 protocol 给出）。 */
  snapshot(at?: Seq): Promise<Snapshot>;
  /** 推送永远在落盘之后；返回的函数取消订阅。 */
  subscribe(afterSeq: Seq, sink: (e: EventEnvelope) => void): () => void;
  blobs: BlobStore;
}
