// 一批草稿变成盖好章的事件（01 第 6.5 节第 3 至 5 步）：第三方来源改成 external（2.2 第 4 条）、按目录校验（产生模块按 modules 认，
// 2.5 末条）、cause 在本条之前、引用的大块内容存在、guard 按最新状态判；都过了才盖 seq、id、ts、v、source，算哈希链（6.3）。
// guard 之后过密钥检查（第 6 步，配了 redactor 才查）。纯函数：时钟、标识、脱敏器经注入的接口，大块内容在不在由调用方先查好交来。
import type { AppendOptions, Clock, DraftBatch, IdGenerator, SecretRedactor } from '@product/contracts';
import type { EpochMs, EventCatalog, EventDraft, EventEnvelope, Seq, SourceRef } from '@product/protocol';
import { eventHash } from '../chain.js';
import { AppendError, SecretBlocked } from './errors.js';
import { screenDrafts } from './screen.js';

/** 服务端实时推算的规则；projection 包 createProjection 给出的对象合这个形状。 */
export interface WriterProjection<S> { readonly projectionVersion: string; initial(): S; apply(state: S, event: EventEnvelope): S }

/** 写入一侧的末尾：最后一条的序号、哈希、时间，和推到这一条时的状态。 */
export interface Cursor<S> { readonly seq: Seq; readonly hash: string; readonly ts: EpochMs; readonly state: S | undefined }

export interface SealDeps<S> {
  readonly catalog: EventCatalog;
  readonly modules: Readonly<Record<string, string>>;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly projection: WriterProjection<S> | undefined;
  /** 不给就不查（测试、工具）；给了却返回 undefined 表示密钥检查还没就绪，不受理写入（01 第 6.5 节第 5 步末）。 */
  readonly redactor?: () => SecretRedactor | undefined;
}

export interface Batch<S> { readonly source: SourceRef; readonly drafts: readonly EventDraft[]; readonly opts: AppendOptions<S> | undefined }

const PRODUCT_FIRST = ['builtin.', 'test.'];

/** 插件标识 → 以哪个模块名写：表里有的照表；builtin.<名字>、test.<名字> 取名字；第三方取插件标识。 */
export function producerOf(source: SourceRef, modules: Readonly<Record<string, string>>): { module: string; trusted: boolean } {
  const first = PRODUCT_FIRST.find((prefix) => source.plugin.startsWith(prefix));
  return { module: modules[source.plugin] ?? (first === undefined ? source.plugin : source.plugin.slice(first.length)), trusted: first !== undefined };
}

/**
 * 拿到这一批的草稿。数组原样交回，guard 照旧在 seal 里判。函数：先判 guard，不成立就不调；
 * 再以 firstSeq = at.seq + 1 同步调一次。at 必须是前面各批都已定下来之后的末尾。抛错、返回的不是数组、返回 Promise，都整批按 invalid 拒绝。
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
    // 写成 async 的函数后来自己也可能失败：挂到交给调用方的这个错误上，不让它变成没人接的拒绝。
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
