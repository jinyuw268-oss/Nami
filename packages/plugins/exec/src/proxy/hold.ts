// 挂起：判定回“先问”的联网连接，不回应、不去连，等 05 的审批有了结果再放行或拒绝（06 第 4.3 节；05 第 8.3 节：等你回答不设期限）。
// 同一个 Agent 在同一个根任务里对同一个站点（主机加端口）的后续连接并入同一条挂起记录，批准后都只连这条记录里那个已经判过的地址；
// 记录的生命：05 回了结果（放行或拒绝）；挂着的连接全走了、或开始时在跑的几次运行都结束了，记为 abandoned 并通知 05 作废那条审批。
import type { Judgement, Logger } from '@product/contracts';
import type { ApprovalId } from '@product/protocol';
import { describeError, type Denial, type DenialLog } from './events.js';
import type { ProxyOwner, ProxyPolicy, ProxyRun } from './types.js';

/** 挂起结束时连接该怎么办：放行（连记录里的地址），或拒绝。 */
export type HoldVerdict = { kind: 'allowed' } | { kind: 'refused'; reason: 'declined' | 'abandoned' | 'failed' };

export interface HeldInfo {
  host: string;
  port: number;
  address: string;
  /** 现在还挂着几条连接。 */
  connections: number;
}

export interface HoldRequest { owner: ProxyOwner; host: string; port: number; address: string }

export interface Hold {
  readonly key: string;
  readonly request: HoldRequest;
  /** 开始时这个主体在跑的几次运行：它们都结束了，这条记录才记为 abandoned。 */
  readonly runs: readonly ProxyRun[];
  /** sandbox.denied 写好了（undefined：没写成，按拒绝处理）。 */
  opened: Promise<Denial | undefined>;
  readonly verdict: Promise<HoldVerdict>;
  readonly finish: (verdict: HoldVerdict) => void;
  connections: number;
  settled: boolean;
  /** 拦截已经交给 05：这个 Promise 在 05 处理完（审批请求已经建好）时兑现；要作废就得等它再通知 05。还没交给 05 时是 undefined。 */
  requested: Promise<void> | undefined;
}

/** voided：05 自己已经把审批作废了（回的是 aborted），不用再通知它。 */
interface Settlement { outcome: 'allowed' | 'denied' | 'abandoned'; verdict: HoldVerdict; approvalId?: ApprovalId; voided?: true }

const ALLOWED: HoldVerdict = { kind: 'allowed' };
const refused = (reason: 'declined' | 'abandoned' | 'failed'): HoldVerdict => ({ kind: 'refused', reason });
const ABANDONED: Settlement = { outcome: 'abandoned', verdict: refused('abandoned') };
const FAILED: Settlement = { outcome: 'denied', verdict: refused('failed') };

/** 05 对这条拦截的回话：放行、拒绝，或要问的话等回答（一直等）。 */
async function outcomeOf(judgement: Judgement): Promise<Settlement> {
  const approvalId = judgement.approvalId;
  const named = (settlement: Settlement): Settlement => (approvalId === undefined ? settlement : { ...settlement, approvalId });
  const decision = judgement.verdict.decision;
  if (decision === 'allow') return named({ outcome: 'allowed', verdict: ALLOWED });
  if (decision !== 'ask' || judgement.outcome === undefined) return named({ outcome: 'denied', verdict: refused('declined') });
  const result = await judgement.outcome;
  if (result.decision === 'approved') return named({ outcome: 'allowed', verdict: ALLOWED });
  return named(result.decision === 'aborted' ? { ...ABANDONED, voided: true } : { outcome: 'denied', verdict: refused('declined') });
}

export const holdKey = (owner: ProxyOwner, host: string, port: number): string => `${owner.agentId} ${owner.rootTaskId} ${host} ${port}`;

export class HoldTable {
  readonly #held = new Map<string, Hold>();
  readonly #denials: DenialLog;
  readonly #policy: ProxyPolicy;
  readonly #log: Logger;
  readonly #spawn: (task: Promise<void>) => void;

  constructor(parts: { denials: DenialLog; policy: ProxyPolicy; log: Logger; spawn: (task: Promise<void>) => void }) {
    this.#denials = parts.denials;
    this.#policy = parts.policy;
    this.#log = parts.log;
    this.#spawn = parts.spawn;
  }

  find(owner: ProxyOwner, host: string, port: number): Hold | undefined {
    return this.#held.get(holdKey(owner, host, port));
  }

  list(): HeldInfo[] {
    return [...this.#held.values()].map((hold) => ({ host: hold.request.host, port: hold.request.port, address: hold.request.address, connections: hold.connections }));
  }

  /**
   * 开一条挂起记录：登记是同步的，之后到的同站连接马上能并进来；写 sandbox.denied、请 05 发审批、等结果都在后台做。
   * run 是这次拦截归的那次运行（最早开始的）。
   */
  open(request: HoldRequest, run: ProxyRun): Hold {
    const key = holdKey(request.owner, request.host, request.port);
    let finish: (verdict: HoldVerdict) => void = () => undefined;
    const verdict = new Promise<HoldVerdict>((resolve) => {
      finish = resolve;
    });
    const hold: Hold = {
      key, request, runs: [...request.owner.runs], opened: Promise.resolve(undefined), verdict, finish, connections: 0, settled: false, requested: undefined,
    };
    this.#held.set(key, hold);
    hold.opened = this.#denials.denied({ owner: request.owner, run, host: request.host, port: request.port, address: request.address, held: true });
    this.#spawn(this.#pursue(hold));
    this.#spawn(this.#watchRuns(hold));
    return hold;
  }

  /** 一条连接并进这条记录，等它的结果。这条连接自己先断开了，记录里少一条；一条都不剩，记录作废。 */
  join(hold: Hold, gone: AbortSignal): Promise<HoldVerdict> {
    if (gone.aborted) return Promise.resolve(refused('abandoned'));
    hold.connections += 1;
    const leave = (): void => {
      hold.connections -= 1;
      if (hold.connections === 0 && !hold.settled) this.#spawn(this.#settle(hold, ABANDONED));
    };
    gone.addEventListener('abort', leave, { once: true });
    return hold.verdict.then((verdict) => {
      gone.removeEventListener('abort', leave);
      return verdict;
    });
  }

  /** 关闭时把还挂着的都记为 abandoned 并通知 05。 */
  async abandonAll(): Promise<void> {
    await Promise.all([...this.#held.values()].map((hold) => this.#settle(hold, ABANDONED)));
  }

  /** 拦截记下以后交给 05，等它回话：一直等，不设期限。 */
  async #pursue(hold: Hold): Promise<void> {
    const denial = await hold.opened;
    if (denial === undefined) {
      await this.#settle(hold, FAILED);
      return;
    }
    if (hold.settled) return;
    let judged: () => void = () => undefined;
    hold.requested = new Promise<void>((resolve) => {
      judged = resolve;
    });
    let settlement: Settlement;
    try {
      const judgement = await this.#policy.intercept({ kind: 'sandbox', seq: denial.seq, denial: denial.data });
      judged();
      // 05 迟迟不回话的时候，记录可能已经由别的原因收尾了（连接走光、运行结束、关闭）：那就不用再等它。
      const answer = await Promise.race([outcomeOf(judgement), hold.verdict.then((): undefined => undefined)]);
      if (answer === undefined) return;
      settlement = answer;
    } catch (error) {
      judged();
      this.#log.error('过滤代理请 05 处理挂起的联网时出错，按拒绝处理', { reason: describeError(error), target: denial.data.target });
      settlement = FAILED;
    }
    await this.#settle(hold, settlement);
  }

  /** 开始时在跑的几次运行都结束了：没有人在等这条连接的结果了。 */
  async #watchRuns(hold: Hold): Promise<void> {
    await Promise.race([Promise.all(hold.runs.map((run) => run.ended)), hold.verdict]);
    await this.#settle(hold, ABANDONED);
  }

  async #settle(hold: Hold, settlement: Settlement): Promise<void> {
    if (hold.settled) return;
    hold.settled = true;
    if (this.#held.get(hold.key) === hold) this.#held.delete(hold.key);
    const denial = await hold.opened;
    if (denial !== undefined) {
      // 先把结果记下，再放行或拒绝：记录里“批准了”总在连接建立之前。
      await this.#denials.resolved(denial, settlement.outcome, settlement.approvalId);
      if (settlement.outcome === 'abandoned' && settlement.voided !== true && hold.requested !== undefined) {
        // 05 还在建这条审批时就通知它作废会落空：等它建好再说。
        await hold.requested;
        await this.#abandon(denial);
      }
    }
    hold.finish(settlement.verdict);
  }

  async #abandon(denial: Denial): Promise<void> {
    try {
      await this.#policy.queue.abandon({ denialId: denial.denialId });
    } catch (error) {
      this.#log.error('过滤代理通知 05 作废挂起的审批时出错', { reason: describeError(error), denialId: denial.denialId });
    }
  }
}
