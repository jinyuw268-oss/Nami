// Implementation record (Section 6.5): Plugins ctx.slot ('journal') the access to writing, reading, subscription, real time calculations, snapshots and large pieces of content.
// The plugs got it.append♪ already bound to your own ♪source (02 Section 5.4); stamp, check, prefix, key check, group submission done in the execution record.
import type { AgentId, BlobRef, CommandId, EventDraft, EventEnvelope, EventType, Seq, Snapshot, TaskId } from '@product/protocol';

/**
 * Presupposition check: In the queue, the judgement is synchronized with the state of the art; if not satisfied, the whole batch is given up.
 * S It's the service-end real-time extrapolation status (01 Section 7.2)WorldState It's...projection In the bag.contracts Only rely on protocol (00 Section 7.2),
 * So it's written into type parameters (tentative, gap reporter): Plugin by Journal<WorldState> Use.
 */
export interface AppendOptions<S = unknown> {
  guard?: (state: Readonly<S>) => true | { reject: string };
}

/**
 * A batch of drafts: array, or a function given to arrays. Events in the same batch and behind are to be cause or the serial number field in the data (e.g., assignment.created.trigger)
 * (a) The function when pointing to the events in front: the turn of the batch, when the previous batch has been set, the execution record is synchronized with the call in the writing queue;
 * firstSeq It's the number that's coming to this first batch, i Article (from 0)firstSeq + i.
 * Order: guard→ Decomposition → Verifying key check writing by directory; guard No, no, no. This batch is not written. Those numbers are useless, and the caller must not keep them.
 * function must be synchronized without writing or waiting; error is not the group that returns, returns Promise, press the whole lot invalid Reject.
 * Only available within process: third-party plugins cross process writing portals only take arrays.
*/
// TODO (P1-08-2: The third-party plugin cross-processed writing entry is denied a function, only a array; that level is not available.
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

/** Large (01 Section 6.4): first staging Write and calculate.sha256, change name after setting; the same content automatically deletes the weight. Text type over SecretRedactor It's...blob Export*/
export interface BlobStore {
  /**
 * copy: As is (document backup, copy of file, attachment to you), one byte unchanged; key saved in the hit is returned only BlobRef Superscript containsSecret (01 Section 6.4.)
 * name: Show filename, write in as it is BlobRef.name; store does not wash, wash does it at both upload and pallet (006)SR-89).
*/
  put(data: Uint8Array | AsyncIterable<Uint8Array>, mime: string, opts?: { copy?: true; name?: string }): Promise<BlobRef>;
  /**
 * To the auxiliary program, the browser writes directly: First get the path to the pending file, then finish writing.commit- No, no, no, no.discard delete the pending file and not submit it (Section 6.4 of 01).
 * opts.name Same put.discard Repeating calls is not wrong.
*/
  stage(): Promise<{ path: string; commit(mime: string, opts?: { name?: string }): Promise<BlobRef>; discard(): Promise<void> }>;
  /** Return cleared with saving policy {purged: true}(01 § 6.6 )*/
  open(ref: BlobRef): Promise<AsyncIterable<Uint8Array> | { purged: true }>;
}

/** append Reasons for abandonment or rejection of the whole batch: guard Preconditions are not valid, the directory is not valid, the key is saved in the hit, and cannot be written in (01 Section 2.5, 6.5).*/
export type JournalRejectReason = 'guard' | 'invalid' | 'secret' | 'write_failed';

/**
 * append Back when the whole batch was not written Promise The blogger says that he is not a member of the opposition.message Yes.guard Reason or verification question.
 * One, "The whole lot of rejections, wrong return to the producer." Sign it again.Promise<EventEnvelope[ Chuckles ] So the shape is provisional.
 */
export interface JournalAppendError extends Error {
  readonly name: 'JournalAppendError';
  readonly reason: JournalRejectReason;
}

export interface Journal<S = unknown> {
  /** Full or no; in the directory durable The type of producer that waits for it to return to do the right thing.drafts Could be a function, see DraftBatch. */
  append(drafts: DraftBatch, opts?: AppendOptions<S>): Promise<EventEnvelope[]>;
  /** By serial number.*/
  read(q: ReadQuery): AsyncIterable<EventEnvelope>;
  /** The events that led to it.*/
  get(seqs: Seq[]): Promise<EventEnvelope[]>;
  head(): Seq;
  /** Service-end real-time extrapolation (01 Section 7.2).*/
  view(): Readonly<S>;
  /** (i) Guided the interface (01 § 8.1; Snapshot. The outer layer by protocol Give it to me.*/
  snapshot(at?: Seq): Promise<Snapshot>;
  /** Push always after the drop; returned function cancels subscription.*/
  subscribe(afterSeq: Seq, sink: (e: EventEnvelope) => void): () => void;
  blobs: BlobStore;
}
