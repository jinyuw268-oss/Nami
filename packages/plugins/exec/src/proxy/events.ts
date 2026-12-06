// Filtering agents for two events (06 Section 4.3, 4.4, 06b Section 12: sandbox.denied (op=net, detectedBy=proxy) and hang-up network has been successful sandbox.denial_resolved.
// (a) The call of a single interception: the subject is only running at this moment, and several times the call of the first time (06 Section 4.3 "When Call Recognized");
// Events subject There's only one location, one that can't be written down, so it's not clear in the record which one is in parallel, it's the price of the document.
import type { IdGenerator, Journal, Logger } from '@product/contracts';
import type { ActorRef, ApprovalId, EventDraft, Id, SandboxDeniedData, Seq } from '@product/protocol';
import type { ProxyOwner, ProxyRun } from './types.js';

const ACTOR: ActorRef = Object.freeze({ kind: 'system', module: 'exec' });

/** (a) "Major: Port" in the event; IPv6 With square brackets.*/
export const targetOf = (host: string, port: number): string => `${host.includes(':') ? `[${host}]` : host}:${port}`;

export const describeError = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export interface DeniedInput {
  owner: ProxyOwner;
  /** Which one of these intercepts was going to be: the first one to start.*/
  run: ProxyRun;
  host: string;
  port: number;
  /** The only address that will go after approval is the one that was handed over to the 05.*/
  address: string;
  held: boolean;
}

/** A intercept that has been recorded; it hangs on to the results, please 05.*/
export interface Denial {
  readonly denialId: Id<'dny'>;
  readonly seq: Seq;
  readonly data: SandboxDeniedData;
  readonly owner: ProxyOwner;
  readonly run: ProxyRun;
}

export class DenialLog {
  readonly #ids: IdGenerator;
  readonly #journal: Pick<Journal, 'append'>;
  readonly #log: Logger;

  constructor(parts: { ids: IdGenerator; journal: Pick<Journal, 'append'>; log: Logger }) {
    this.#ids = parts.ids;
    this.#journal = parts.journal;
    this.#log = parts.log;
  }

  /** Write sandbox.denied...cannot write (execution record denied)undefined And write in the log, caller by rejection: no record, no approval to issue.*/
  async denied(input: DeniedInput): Promise<Denial | undefined> {
    const data: SandboxDeniedData = {
      denialId: this.#ids.next('dny'),
      runId: input.run.runId,
      subject: { kind: 'tool_call', toolCallId: input.run.toolCallId, agentId: input.owner.agentId },
      op: 'net',
      target: targetOf(input.host, input.port),
      resolved: input.address,
      detectedBy: 'proxy',
      held: input.held,
    };
    const draft: EventDraft<'sandbox.denied'> = {
      type: 'sandbox.denied', provenance: 'observed', actor: ACTOR,
      scope: { rootTaskId: input.owner.rootTaskId, agentId: input.owner.agentId }, corr: input.run.toolCallId, data,
    };
    try {
      const [envelope] = await this.#journal.append([draft]);
      if (envelope === undefined) throw new Error('append 没有返回写入的事件');
      return { denialId: data.denialId, seq: envelope.seq, data, owner: input.owner, run: input.run };
    } catch (error) {
      this.#log.error('过滤代理没能写下 sandbox.denied，这个连接按拒绝处理', { reason: describeError(error), target: data.target });
      return undefined;
    }
  }

  /** Write sandbox.denial_resolved, cause Point it at that one.sandbox.denied...can't write a log: the connection has been processed by result.*/
  async resolved(denial: Denial, outcome: 'allowed' | 'denied' | 'abandoned', approvalId?: ApprovalId): Promise<void> {
    const draft: EventDraft<'sandbox.denial_resolved'> = {
      type: 'sandbox.denial_resolved', provenance: 'observed', actor: ACTOR,
      scope: { rootTaskId: denial.owner.rootTaskId, agentId: denial.owner.agentId }, corr: denial.run.toolCallId, cause: denial.seq,
      data: { denialId: denial.denialId, outcome, ...(approvalId === undefined ? {} : { approvalId }) },
    };
    try {
      await this.#journal.append([draft]);
    } catch (error) {
      this.#log.error('过滤代理没能写下 sandbox.denial_resolved', { reason: describeError(error), denialId: denial.denialId, outcome });
    }
  }
}
