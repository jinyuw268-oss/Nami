// 过滤代理测试的假部件：假的审批与权限、假的日志、带目录校验的内存执行记录；不碰网络（CR-15）。
import type { ApprovalOutcome, Interception, Judgement, Logger, PolicyVerdict } from '@product/contracts';
import {
  coreEventCatalog, sandboxDenialResolvedData, sandboxDeniedData, type AgentId, type ApprovalId, type EventEnvelope, type EventType, type JsonValue,
  type PolicyDecision, type SandboxDenialResolvedData, type SandboxDeniedData, type TaskId,
} from '@product/protocol';
import { FakeClock, MemoryJournal, SeededIds } from '@product/testkit';
import type { ProxyPolicy } from '../../src/proxy/types.js';

/** 取出一个一定有的值；没有就是测试写错了，直接失败。 */
export function must<T>(value: T | undefined, what = '值'): T {
  if (value === undefined) throw new Error(`应该有${what}，实际没有`);
  return value;
}

// ---- 等待 ----

const nextTurn = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve); });

/** 轮询一个条件直到成立：用事件循环的轮次让出，不用定时器；超过 10 秒还不成立就失败。 */
export async function waitFor(what: string, condition: () => boolean): Promise<void> {
  const deadline = process.hrtime.bigint() + 10_000_000_000n;
  while (!condition()) {
    if (process.hrtime.bigint() > deadline) throw new Error(`等了 10 秒，仍然没有：${what}`);
    await nextTurn();
  }
}

export interface Deferred<T> { promise: Promise<T>; resolve(value: T): void; reject(error: Error): void }

export function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

// ---- 假的审批与权限 ----

export interface SiteQuery { agentId: AgentId; rootTaskId: TaskId; channel: 'browser' | 'proxy'; scheme: string; host: string; port: number; url?: string; resolved?: string }

const verdictOf = (decision: PolicyDecision): PolicyVerdict => ({ decision, rule: 'C-40.3', category: 'site', actions: [], mode: 'workspace_auto', agentText: '' });

/** 一次 intercept：测试用 approve、decline、abort 给回答。 */
export interface Interrupt { record: Interception; approvalId: ApprovalId; answer: Deferred<ApprovalOutcome> }

export class FakePolicy implements ProxyPolicy {
  readonly queries: SiteQuery[] = [];
  readonly interceptions: Interrupt[] = [];
  readonly abandoned: { denialId?: string; blockId?: string }[] = [];
  /** decideSite 怎么答；默认拒绝。 */
  decide: (query: SiteQuery) => PolicyDecision = () => 'deny';
  /** intercept 的直接回话；不设（默认）就是“先问”，等测试给回答。 */
  immediate: PolicyDecision | undefined;
  failIntercept = false;
  failDecide = false;
  readonly #ids: SeededIds;

  constructor(ids: SeededIds) {
    this.#ids = ids;
  }

  decideSite = (query: SiteQuery): PolicyDecision => {
    this.queries.push(query);
    if (this.failDecide) throw new Error('decideSite 坏了');
    return this.decide(query);
  };

  intercept = (record: Interception): Promise<Judgement> => {
    if (this.failIntercept) return Promise.reject(new Error('intercept 坏了'));
    const answer = deferred<ApprovalOutcome>();
    const approvalId = this.#ids.next('apr');
    this.interceptions.push({ record, approvalId, answer });
    if (this.immediate !== undefined) return Promise.resolve({ verdict: verdictOf(this.immediate), decidedSeq: record.seq });
    return Promise.resolve({ verdict: verdictOf('ask'), decidedSeq: record.seq, approvalId, outcome: answer.promise });
  };

  readonly queue = {
    // 照真的队列：挂起的对象先结束了，那条审批作废（等着回答的承诺以 aborted 兑现）。
    abandon: (ref: { denialId?: string; blockId?: string }): Promise<void> => {
      this.abandoned.push(ref);
      for (const pending of this.interceptions) {
        if (pending.record.kind === 'sandbox' && pending.record.denial.denialId === ref.denialId) this.abort(pending);
      }
      return Promise.resolve();
    },
  };

  /** 等第 n 次（从 1 起）intercept 到达，返回它。 */
  async intercepted(n = 1): Promise<Interrupt> {
    await waitFor(`第 ${n} 次 intercept`, () => this.interceptions.length >= n);
    const found = this.interceptions[n - 1];
    if (found === undefined) throw new Error('不会到这里');
    return found;
  }

  approve(at: Interrupt): void {
    at.answer.resolve({ decision: 'approved', resolvedSeq: at.record.seq + 1, agentText: '批准了' });
  }

  decline(at: Interrupt): void {
    at.answer.resolve({ decision: 'denied', resolvedSeq: at.record.seq + 1, agentText: '拒绝了' });
  }

  abort(at: Interrupt): void {
    at.answer.resolve({ decision: 'aborted', resolvedSeq: at.record.seq + 1, agentText: '作废了' });
  }
}

// ---- 假的日志 ----

export interface LogEntry { level: 'debug' | 'info' | 'warn' | 'error'; msg: string; fields: Readonly<Record<string, JsonValue>> | undefined }

export class SpyLogger implements Logger {
  readonly entries: LogEntry[] = [];
  debug(msg: string, fields?: Readonly<Record<string, JsonValue>>): void { this.entries.push({ level: 'debug', msg, fields }); }
  info(msg: string, fields?: Readonly<Record<string, JsonValue>>): void { this.entries.push({ level: 'info', msg, fields }); }
  warn(msg: string, fields?: Readonly<Record<string, JsonValue>>): void { this.entries.push({ level: 'warn', msg, fields }); }
  error(msg: string, fields?: Readonly<Record<string, JsonValue>>): void { this.entries.push({ level: 'error', msg, fields }); }
  at(level: LogEntry['level']): LogEntry[] { return this.entries.filter((entry) => entry.level === level); }
}

/** 事件数据按目录里登记的格式取出来（不合格直接失败）。 */
export function deniedOf(event: EventEnvelope): SandboxDeniedData {
  const checked = sandboxDeniedData.check(event.data);
  if (!checked.ok) throw new Error('sandbox.denied 的数据不合格');
  return checked.value;
}

export function resolvedOf(event: EventEnvelope): SandboxDenialResolvedData {
  const checked = sandboxDenialResolvedData.check(event.data);
  if (!checked.ok) throw new Error('sandbox.denial_resolved 的数据不合格');
  return checked.value;
}

export const SYSTEM_SOURCE = { plugin: 'builtin.exec', version: '0.0.0' } as const;

/** 假时钟、有种子的标识、按核心目录校验的内存执行记录（草稿不合格会在写入时被拒绝）。 */
export function fakeCore(): { ids: SeededIds; journal: MemoryJournal; policy: FakePolicy; log: SpyLogger } {
  const clock = new FakeClock();
  const ids = new SeededIds({ seed: 2026, clock });
  return { ids, journal: new MemoryJournal({ clock, ids, catalog: coreEventCatalog, source: SYSTEM_SOURCE }), policy: new FakePolicy(ids), log: new SpyLogger() };
}

/** 读出某一类事件。 */
export async function eventsOf(journal: MemoryJournal, type: EventType): Promise<EventEnvelope[]> {
  const found: EventEnvelope[] = [];
  for await (const event of journal.read({ types: [type] })) found.push(event);
  return found;
}
