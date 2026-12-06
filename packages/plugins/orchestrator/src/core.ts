// 协作编排各部分共用的：依赖、推算、带前提检查的写入、委派的证据、失败三条。
// 每次写入都是一次带前提检查的 Journal.append：先按当前推算判一次给出清楚的错误，同样的判断再作为 guard 交给执行记录（01 第 6.5 节）。
import type { AgentRun, AgentRuntime, BlobStore, Clock, DraftBatch, IdGenerator, Journal, Logger, ModelSummary } from '@product/contracts';
import { buildEvidence, type AssignmentState } from '@product/projection';
import type {
  AbortReason, ActorRef, AgentId, AssignmentError, AssignmentId, EventEnvelope, Evidence, Layer, PermissionCeiling, TaskId,
} from '@product/protocol';
import { failure, said, SYSTEM } from './drafts.js';
import { guardReason, OrchestratorFailure } from './errors.js';
import { guardOf, isWorld, type Check, type World } from './world.js';

export type Provider = Pick<AgentRuntime, 'start'>;

export interface OrchestratorDeps {
  journal: Pick<Journal, 'append' | 'view' | 'read' | 'subscribe' | 'head'> & { blobs: Pick<BlobStore, 'put' | 'open'> };
  clock: Clock;
  ids: IdGenerator;
  /** 按 SubAgentProviderId 取提供者；内置的是 'builtin'（做事循环）。 */
  providers(): Readonly<Record<string, Provider>>;
  /** 05 的 PolicyEngine.queue.abort（04b 第 10 节的表）。 */
  abortApprovals?(sel: { assignmentId?: AssignmentId; agentId?: AgentId; rootTaskId?: TaskId }, reason: AbortReason): Promise<unknown>;
  log?: Pick<Logger, 'error' | 'warn'>;
  /** 03 的 ModelGateway.models()：用到默认模型时查它可不可用（03 第 8.7 节）；不给就不查可用性。 */
  models?(): readonly ModelSummary[];
  /** 05 的 PolicyEngine.validateSites：propose_plan 检查方案项网站写法（04b 第 4.1 节）；不给则有 sites 时记一条问题。 */
  validateSites?(entries: readonly string[]): { rules: { host: string; subdomains: boolean }[]; problems: string[] };
  /** 05 的 PolicyEngine.ceilingForNewAgent：确认方案建新 Agent 时取权限上限（04b 第 4.2 节）；不给则按项的层给 workspace_auto。 */
  ceilingForNewAgent?(leadAgentId: AgentId, rootTaskId: TaskId, layers: Layer[]): PermissionCeiling;
}

export interface Live { run: AgentRun; abort: AbortController }

export const invalidState = (message: string): OrchestratorFailure => new OrchestratorFailure('precondition_failed', message, { domain: 'task.invalid_state' });

export const running = (id: AssignmentId): Check => (world) =>
  world.assignments[id]?.status.value === 'running' ? undefined : invalidState(`委派 ${id} 不在进行中`);

export class Ctx {
  readonly deps: OrchestratorDeps;
  readonly runs = new Map<AssignmentId, Live>();
  /** deliver 核对连续不过的次数（04b 第 6.1 节、04 第 3.7 节）。不进执行记录；通过一次就删掉。 */
  readonly verificationMisses = new Map<AssignmentId, number>();

  constructor(deps: OrchestratorDeps) {
    this.deps = deps;
  }

  world(): World {
    const view = this.deps.journal.view();
    if (!isWorld(view)) throw new Error('执行记录的推算不是 WorldState，协作编排没法判断前提');
    return view;
  }

  async write(drafts: DraftBatch, check: Check): Promise<EventEnvelope[]> {
    const before = check(this.world());
    if (before !== undefined) throw before;
    try {
      return await this.deps.journal.append(drafts, { guard: guardOf(check) });
    } catch (error) {
      const reason = guardReason(error);
      // 预期失败：写入那一刻前提已不成立（别的写入抢先了），按当时的状态给出原因。
      if (reason === undefined) throw error;
      throw check(this.world()) ?? new OrchestratorFailure('precondition_failed', reason);
    }
  }

  async eventsOf(rootTaskId: TaskId, types?: EventEnvelope['type'][]): Promise<EventEnvelope[]> {
    const out: EventEnvelope[] = [];
    for await (const e of this.deps.journal.read({ rootTaskId, ...(types === undefined ? {} : { types }) })) out.push(e);
    return out;
  }

  /** 证据（04b 第 6.3 节）：这次委派的全部事件。 */
  async evidenceOf(asg: AssignmentState): Promise<{ events: EventEnvelope[]; evidence: Evidence }> {
    const events = (await this.eventsOf(asg.rootTaskId)).filter((e) => e.scope.assignmentId === asg.assignmentId);
    return { events, evidence: buildEvidence(events) };
  }

  need(id: AssignmentId): AssignmentState {
    const asg = this.world().assignments[id];
    if (asg === undefined) throw new OrchestratorFailure('not_found', `没有委派 ${id}`);
    return asg;
  }

  /** 6.5：干活委派失败，同一批写失败三条。 */
  async failed(id: AssignmentId, error: AssignmentError, actor: ActorRef = SYSTEM, summary?: string): Promise<void> {
    const asg = this.need(id);
    const { evidence } = await this.evidenceOf(asg);
    await this.write(failure(asg, error, evidence, actor, summary === undefined ? undefined : said(summary)), running(id));
  }
}
