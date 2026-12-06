// Hang up: decide on the "first-in" connection, no response, no connection, until the approval of 05 is completed before release or rejection (06 Section 4.3; 05 Section 8.3: no deadline for your answer).
// Same.Agent (a) The subsequent connection to the same site (host plus port) in the same root task is added to the same record and is then added to the same record, even the address already determined in the same record;
// Recorded life: 05 returned the result (leaved or rejected); all the attached connections were gone or several runnings were terminated at the beginning, as follows: abandoned And notify the 05 to cancel the approval.
import type { Judgement, Logger } from '@product/contracts';
import type { ApprovalId } from '@product/protocol';
import { describeError, type Denial, type DenialLog } from './events.js';
import type { ProxyOwner, ProxyPolicy, ProxyRun } from './types.js';

/** What happens when the connection closes: release (or even address in the record), or refuse.*/
export type HoldVerdict = { kind: 'allowed' } | { kind: 'refused'; reason: 'declined' | 'abandoned' | 'failed' };

export interface HeldInfo {
  host: string;
  port: number;
  address: string;
  /** There's still a few connections.*/
  connections: number;
}

export interface HoldRequest { owner: ProxyOwner; host: string; port: number; address: string }

export interface Hold {
  readonly key: string;
  readonly request: HoldRequest;
  /** The subject was running several times at the beginning: they were all over, so this record was recorded as abandoned. */
  readonly runs: readonly ProxyRun[];
  /** sandbox.denied It's done.undefined: Not written, by rejecting)*/
  opened: Promise<Denial | undefined>;
  readonly verdict: Promise<HoldVerdict>;
  readonly finish: (verdict: HoldVerdict) => void;
  connections: number;
  settled: boolean;
  /** Interception has been delivered to 05: this.Promise 05 when it's done (the approval request is already in place); to be invalidated, it will be until it has notified 05.undefined. */
  requested: Promise<void> | undefined;
}

/** voided:05 has already invalidated the approval.aborted No more notice.*/
interface Settlement { outcome: 'allowed' | 'denied' | 'abandoned'; verdict: HoldVerdict; approvalId?: ApprovalId; voided?: true }

const ALLOWED: HoldVerdict = { kind: 'allowed' };
const refused = (reason: 'declined' | 'abandoned' | 'failed'): HoldVerdict => ({ kind: 'refused', reason });
const ABANDONED: Settlement = { outcome: 'abandoned', verdict: refused('abandoned') };
const FAILED: Settlement = { outcome: 'denied', verdict: refused('failed') };

/** 05 Reply to this intercept: release, refuse, or ask questions and answers (waiting all the time).*/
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
   * (a) A record of the suspension: registration is synchronized and the subsequent connection to the station is immediately available and entered; sandbox.denied Please issue a clearance for the 05s, and the results are done backstage.
   * run It was the first time I stopped coming back.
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

  /** One connection and enter it, and it's the result. This link is broken up, and one is missing in the record, and none is left, and the record is broken.*/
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

  /** Remember what's hanging when you close it.abandoned And notifying 005.*/
  async abandonAll(): Promise<void> {
    await Promise.all([...this.#held.values()].map((hold) => this.#settle(hold, ABANDONED)));
  }

  /** Take a check and give it to 05, and wait for it to answer: wait until it's over, no deadline.*/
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
      // 05 When you're late, the records may have been closed for another reason (links are gone, run is over, off): Then there's no need to wait for it.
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

  /** The first few running runs are over: no one's waiting for the connection.*/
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
      // First, we write down the results, then release or reject: "Approval" in the records is always before the connection is established.
      await this.#denials.resolved(denial, settlement.outcome, settlement.approvalId);
      if (settlement.outcome === 'abandoned' && settlement.voided !== true && hold.requested !== undefined) {
        // 05. Inform it when it's finished: when it's done.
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
