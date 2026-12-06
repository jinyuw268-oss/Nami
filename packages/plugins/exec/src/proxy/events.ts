// 过滤代理写的两种事件（06 第 4.3、4.4 节，06b 第 12 节）：sandbox.denied（op=net，detectedBy=proxy）和挂起的联网有了结果的 sandbox.denial_resolved。
// 一次拦截归哪次调用：这个主体此刻只有一次运行就归它，有几次就归最早开始的那次（06 第 4.3 节“认到哪次调用”）；
// 事件的 subject 只有一个位置，写不下“这几条之一”，所以记录里看不出是并行的哪一条，这是文档写明的代价。
import type { IdGenerator, Journal, Logger } from '@product/contracts';
import type { ActorRef, ApprovalId, EventDraft, Id, SandboxDeniedData, Seq } from '@product/protocol';
import type { ProxyOwner, ProxyRun } from './types.js';

const ACTOR: ActorRef = Object.freeze({ kind: 'system', module: 'exec' });

/** 事件里的“主机:端口”；IPv6 带方括号。 */
export const targetOf = (host: string, port: number): string => `${host.includes(':') ? `[${host}]` : host}:${port}`;

export const describeError = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export interface DeniedInput {
  owner: ProxyOwner;
  /** 这次拦截归哪次运行：最早开始的那次。 */
  run: ProxyRun;
  host: string;
  port: number;
  /** 代理解析到的、交给 05 判的、也是批准后唯一会去连的地址（05；06 第 4.3 节）。 */
  address: string;
  held: boolean;
}

/** 已经写进记录的一条拦截；挂起的靠它写结果、请 05 作废。 */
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

  /** 写 sandbox.denied。写不成（执行记录拒绝）返回 undefined 并记日志，调用方按拒绝处理：没有记录就没有审批可发。 */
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

  /** 写 sandbox.denial_resolved，cause 指向那条 sandbox.denied。写不成只记日志：连接已经按结果处理了。 */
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
