// A set of drafts became well-stamped events (01 Section 6.5 3 to 5: change from third-party source to external (2.2 Article 4), by catalog (generation module by modules Recognize,
// 2.5, p. 2), cause Before this article, large portions of the quoted content existed, guard I'm gonna get it up to date; it's gonna be over.seq, id, ts, v, source Hashi chain (6.3).
// guard Then pass the key check (step 6, match)redactor Only) Pure function: clock, marking, de-sensitizer interface, large pieces of content not checked for handing out by caller.
import type { AppendOptions, Clock, DraftBatch, IdGenerator, SecretRedactor } from '@product/contracts';
import type { EpochMs, EventCatalog, EventDraft, EventEnvelope, Seq, SourceRef } from '@product/protocol';
import { eventHash } from '../chain.js';
import { AppendError, SecretBlocked } from './errors.js';
import { screenDrafts } from './screen.js';

/** (a) Rules for real-time calculation of the service end; projection Package createProjection Gives the object to this shape.*/
export interface WriterProjection<S> { readonly projectionVersion: string; initial(): S; apply(state: S, event: EventEnvelope): S }

/** Write at the end of the side: the serial number of the last one, Hash, time, and the state of the article when it is pushed.*/
export interface Cursor<S> { readonly seq: Seq; readonly hash: string; readonly ts: EpochMs; readonly state: S | undefined }

export interface SealDeps<S> {
  readonly catalog: EventCatalog;
  readonly modules: Readonly<Record<string, string>>;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly projection: WriterProjection<S> | undefined;
  /** No, no, no, no, no.undefined Means key check is not ready and not written.*/
  readonly redactor?: () => SecretRedactor | undefined;
}

export interface Batch<S> { readonly source: SourceRef; readonly drafts: readonly EventDraft[]; readonly opts: AppendOptions<S> | undefined }

const PRODUCT_FIRST = ['builtin.', 'test.'];

/** Plugin identification → Name of module: a table of the table; builtin.The name.test.< Name >; third party to take plugin identification.*/
export function producerOf(source: SourceRef, modules: Readonly<Record<string, string>>): { module: string; trusted: boolean } {
  const first = PRODUCT_FIRST.find((prefix) => source.plugin.startsWith(prefix));
  return { module: modules[source.plugin] ?? (first === undefined ? source.plugin : source.plugin.slice(first.length)), trusted: first !== undefined };
}

/**
 * The first group of people to be able to get the drafts of the batch.guard As usual.seal Inverted. Function: Prejudiced guard, without a match;
 * And then...firstSeq = at.seq+1 sync once.at Must be the end of the previous batch. Put it right. It's not the arrays that return.Promise, press the whole lot invalid Reject.
*/
export function draftsOf<S>(deps: SealDeps<S>, at: Cursor<S>, input: DraftBatch, opts: AppendOptions<S> | undefined): { drafts: readonly EventDraft[]; opts: AppendOptions<S> | undefined } | AppendError {
  if (typeof input !== 'function') return { drafts: input, opts };
  const rejected = judge(deps, at, opts);
  if (rejected !== undefined) return rejected;
  let out: unknown;
  try {
    out = input(at.seq + 1);
  } catch (thrown) {
    return new AppendError('invalid', `草稿函数出错：${thrown instanceof Error ? thrown.message : String(thrown)}`);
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

function judge<S>(deps: SealDeps<S>, at: Cursor<S>, opts: AppendOptions<S> | undefined): AppendError | undefined {
  const guard = opts?.guard;
  if (guard === undefined) return undefined;
  if (deps.projection === undefined || at.state === undefined) throw new Error('带 guard 的写入要求写入一侧配了推算规则');
  const verdict = guard(at.state);
  return verdict === true ? undefined : new AppendError('guard', verdict.reject);
}

export function seal<S>(deps: SealDeps<S>, at: Cursor<S>, batch: Batch<S>, blobExists: (hash: string) => boolean): { events: EventEnvelope[]; cursor: Cursor<S> } | AppendError {
  const { module, trusted } = producerOf(batch.source, deps.modules);
  let drafts = batch.drafts.map((draft): EventDraft => (trusted ? draft : { ...draft, provenance: 'external' }));
  for (const [i, draft] of drafts.entries()) {
    const checked = deps.catalog.checkDraft(draft, module);
    if (!checked.ok) return new AppendError('invalid', `第 ${i + 1} 条：${checked.issues.map((issue) => `${issue.path} ${issue.message}`).join('；')}`);
    if (draft.cause !== undefined && draft.cause >= at.seq + 1 + i) return new AppendError('invalid', `第 ${i + 1} 条：cause 要小于本条的序号 ${at.seq + 1 + i}`);
    if ((draft.blobs ?? []).some((ref) => !blobExists(ref.hash))) return new AppendError('invalid', `第 ${i + 1} 条：引用的大块内容不存在（01 第 6.4 节）`);
  }
  const rejected = judge(deps, at, batch.opts);
  if (rejected !== undefined) return rejected;
  if (deps.redactor !== undefined) {
    const redactor = deps.redactor();
    if (redactor === undefined) return new AppendError('secret', '密钥检查还没就绪，不受理写入（01 第 6.5 节第 5 步末）');
    const screened = screenDrafts(redactor, drafts, module, Math.max(at.ts, deps.clock.now()));
    if ('blocked' in screened) return new SecretBlocked(screened.blocked);
    drafts = screened.drafts;
  }
  const events: EventEnvelope[] = [];
  let { seq, hash, ts, state } = at;
  for (const [i, draft] of drafts.entries()) {
    seq += 1;
    ts = Math.max(ts, deps.clock.now());
    const body: EventEnvelope = {
      seq, id: deps.ids.next('evt'), ts, type: draft.type, v: draft.v ?? deps.catalog.get(draft.type)?.v ?? 1,
      provenance: draft.provenance, source: batch.source, actor: draft.actor, scope: draft.scope, data: draft.data,
      ...(draft.corr === undefined ? {} : { corr: draft.corr }),
      ...(draft.cause === undefined ? {} : { cause: draft.cause }),
      ...(draft.blobs === undefined ? {} : { blobs: draft.blobs }),
      ...(draft.via === undefined ? {} : { via: draft.via }),
      hash: '',
    };
    const next = eventHash(hash, body);
    if (!next.ok) return new AppendError('invalid', `第 ${i + 1} 条：有写不进 JSON 的值（${next.issues.map((issue) => issue.path).join('、')}）`);
    const event = { ...body, hash: next.value };
    events.push(event);
    hash = next.value;
    if (deps.projection !== undefined && state !== undefined) state = deps.projection.apply(state, event);
  }
  return { events, cursor: { seq, hash, ts, state } };
}
