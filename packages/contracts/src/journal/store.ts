// Record storage and in-house fitting layer (Section 6.7 01), preservation strategy and management portal (Section 6.6 01).
// JournalStore is half of the remote (02 Section 5.3)R1 to R5) if only it is realized by third parties when they assume the record of execution; JournalCore Only for kernels; JournalAdmin Only desktop session route for the main interface.
// Save Policy RetentionPolicy Yes.protocol (journal.retention_changed The data, P1-06), here quote.
import type { ActorRef, BlobRef, ConfirmedVia, EventEnvelope, RetentionPolicy, Seq, SourceRef, TaskId } from '@product/protocol';
import type { AppendOptions, DraftBatch, Journal } from './journal.js';

/** Only, read the number, stamp, count the Hash event and the big pieces. The note says the time is time out of every method and can't be cancelled.*/
export interface JournalStore {
  /** (a) Whole batch, full or no; seq It must be right at the end, Hashi must be taken 10 seconds, not canceled.*/
  appendSealed(events: EventEnvelope[]): Promise<{ seq: Seq; hash: string }>;
  /** Raised by serial number, maximum limit Article 10 seconds, cancel.*/
  readRange(q: { afterSeq: Seq; untilSeq?: Seq; limit: number }): Promise<EventEnvelope[]>;
  /** The last one's serial number and Hash, empty record is {.seq: 0, hash:''2 seconds, cancel.*/
  tail(): Promise<{ seq: Seq; hash: string }>;
  /** Large pieces of content by block.base64 String, not exceeding 1 per block MB 5 seconds.*/
  blobBegin(mime: string): Promise<{ uploadId: string }>;
  /** Ten seconds, we can cancel.*/
  blobChunk(uploadId: string, chunk: string): Promise<void>;
  /** Ten seconds, not canceled.*/
  blobCommit(uploadId: string): Promise<BlobRef>;
  /** Ten seconds, we can cancel.*/
  blobRead(ref: BlobRef, offset: number, length: number): Promise<string | { purged: true }>;
}

/** Only for kernels: stamped for entry; emptied of all history (re-checked in line for "no active root").*/
export type JournalCore<S = unknown> = Journal<S> & {
  /** drafts It can be a function, semantic.Journal.append (DraftBatch). */
  appendAs(source: SourceRef, drafts: DraftBatch, opts?: AppendOptions<S>): Promise<EventEnvelope[]>;
  clearAll(req: { actor: ActorRef; confirmedVia: ConfirmedVia }): Promise<{ ok: true; removedSegments: number } | { ok: false; reason: 'root_tasks_running' }>;
};

/** Only desktop session route for the main interface.actor The founder of this order.commandId,01 Section 2.1)*/
export interface JournalAdmin {
  /** Write journal.retention_changed. */
  setRetention(policy: RetentionPolicy, actor: ActorRef): Promise<void>;
  /** Clear the big piece of the job, write one in each piece blob.purged (reason=user). */
  purgeRootTask(rootTaskId: TaskId, actor: ActorRef): Promise<{ purged: number }>;
  /** Return immediately; write after writing journal.exported (01 I'm sorry 9.3 Section). */
  exportJournal(
    req: { fromSeq?: Seq; toSeq?: Seq; rootTaskIds?: TaskId[]; include: { screenshots: boolean; fileBackups: boolean } },
    actor: ActorRef,
  ): Promise<{ exportId: string }>;
}
