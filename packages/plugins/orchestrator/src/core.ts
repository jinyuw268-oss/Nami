// Collaborative organization of the various components shared: dependency, extrapolation, inclusion with a pre-screening, evidence of assignment, three failed.
// Every writing is checked with a premise.Journal.append: to give a clear error in the current calculation, the same judgement before the action guard Transfer to the enforcement record (Section 6.5 of 01).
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
  /** Press SubAgentProviderId Take providers; inline is 'builtin'(Closed)*/
  providers(): Readonly<Record<string, Provider>>;
  /** 05 PolicyEngine.queue.abort (04b Section 10, table*/
  abortApprovals?(sel: { assignmentId?: AssignmentId; agentId?: AgentId; rootTaskId?: TaskId }, reason: AbortReason): Promise<unknown>;
  log?: Pick<Logger, 'error' | 'warn'>;
  /** 03 ModelGateway.models (: Checking the default model is not available (03 Section 87); no availability is checked.*/
  models?(): readonly ModelSummary[];
  /** 05 PolicyEngine.validateSites: propose_plan Check program site writing (%)04b Section 4.1; if not sites There's a problem with the timebook.*/
  validateSites?(entries: readonly string[]): { rules: { host: string; subdomains: boolean }[]; problems: string[] };
  /** 05 PolicyEngine.ceilingForNewAgent: Confirmation of the programme for newer construction Agent Time-extended permissions (%2)04b Section 4.2; in case of non-delivery, by layer workspace_auto. */
  ceilingForNewAgent?(leadAgentId: AgentId, rootTaskId: TaskId, layers: Layer[]): PermissionCeiling;
}

export interface Live { run: AgentRun; abort: AbortController }

export const invalidState = (message: string): OrchestratorFailure => new OrchestratorFailure('precondition_failed', message, { domain: 'task.invalid_state' });

export const running = (id: AssignmentId): Check => (world) =>
  world.assignments[id]?.status.value === 'running' ? undefined : invalidState(`委派 ${id} 不在进行中`);

export class Ctx {
  readonly deps: OrchestratorDeps;
  readonly runs = new Map<AssignmentId, Live>();
  /** deliver Checks of unconscionable numbers (in thousands of cases)04b Section 6.1, 04 Section 3.7.*/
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
      // Expected failure: the premise that the moment was written is no longer valid (others preempted) and the reason is given in the state of the day.
      if (reason === undefined) throw error;
      throw check(this.world()) ?? new OrchestratorFailure('precondition_failed', reason);
    }
  }

  async eventsOf(rootTaskId: TaskId, types?: EventEnvelope['type'][]): Promise<EventEnvelope[]> {
    const out: EventEnvelope[] = [];
    for await (const e of this.deps.journal.read({ rootTaskId, ...(types === undefined ? {} : { types }) })) out.push(e);
    return out;
  }

  /** Evidence (in thousands of euros)04b Section 6.3: All incidents of this assignment. 6*/
  async evidenceOf(asg: AssignmentState): Promise<{ events: EventEnvelope[]; evidence: Evidence }> {
    const events = (await this.eventsOf(asg.rootTaskId)).filter((e) => e.scope.assignmentId === asg.assignmentId);
    return { events, evidence: buildEvidence(events) };
  }

  need(id: AssignmentId): AssignmentState {
    const asg = this.world().assignments[id];
    if (asg === undefined) throw new OrchestratorFailure('not_found', `没有委派 ${id}`);
    return asg;
  }

  /** 6.5: Work assignment failed, three failed in the same series.*/
  async failed(id: AssignmentId, error: AssignmentError, actor: ActorRef = SYSTEM, summary?: string): Promise<void> {
    const asg = this.need(id);
    const { evidence } = await this.evidenceOf(asg);
    await this.write(failure(asg, error, evidence, actor, summary === undefined ? undefined : said(summary)), running(id));
  }
}
