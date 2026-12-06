// Engine sharing component: read extrapolation, write events, and the answerer only handles one at a time; the answer is valid only once by writing a prefix (8.2).
import type {
  AgentId, ApprovalId, ApprovalResolvedData, ClassifiedAction, EventDraft, EventEnvelope, EventType, Grant, Layer, PayloadOf, PermissionCeiling, PlanId,
  PolicyDecidedData, Scope, Seq, TaskId, ToolCallId,
} from '@product/protocol';
import type { AppendOptions, ApprovalOutcome, Clock, IdGenerator, Journal, JournalAppendError, PolicyInput, PolicyView, Reviewer } from '@product/contracts';
import { effectiveCeiling } from './pure/ceiling.js';
import type { Who } from './pure/grants.js';
import type { RecentDecision } from './reviewer.js';
import { apply, initialState, type ApprovalState, type PolicyState, type PolicyWorld } from './state.js';

/** Fact of the programme (in millions of United States dollars)04b Here: Manager, every website and layer, the ceiling.*/
export interface PlanFacts {
  readonly leadAgentId: AgentId; readonly rootTaskId: TaskId;
  readonly items: readonly { readonly itemId: string; readonly sites: readonly string[]; readonly layers: readonly Layer[]; readonly requested?: PermissionCeiling }[];
}

export interface PolicyDeps {
  /** The plugins are here.Journal<WorldState>; engine only read approvals, authorization, slots.*/
  readonly journal: Journal<PolicyWorld>;
  readonly ids: IdGenerator;
  /** 60 seconds (8.3) for the trial; when you answer the request, you do not count.*/
  readonly clock: Clock;
  /** Holder of the "model review" position; request is always given to you when you don't have it. Every time you read it, the plugin is given to the extension point.getter. */
  readonly reviewer?: Reviewer | undefined;
  /** The determination view comes from the rest of the start parameters and extrapolation; slotting, cap, authorization, "only once", set by the engine.*/
  readonly base: (who: Who) => Omit<PolicyView, 'mode' | 'ceiling' | 'grants' | 'onceApprovals' | 'settings'>;
  /** Agent (a) The ceiling for the individual, the head of the root mission (04 to); parent/children Here, 7.2. Back to the affected group.*/
  readonly agents: {
    ceiling(agentId: AgentId): PermissionCeiling;
    lead(rootTaskId: TaskId): AgentId | undefined;
    parentOf?(agentId: AgentId): AgentId | undefined;
    childrenOf?(leadAgentId: AgentId): readonly AgentId[];
  };
  /** If you can't find it, you can tell whether you don't have it or not (it's not a version).previewPlan Here.details.missing). */
  readonly plan?: (planId: PlanId, revision: number) => PlanFacts | { missing: 'plan' | 'revision' };
  /** plan.confirmed Then find the root of the program and the head (7.2); skip the program-induced back-down writing without time.*/
  readonly planRoot?: (planId: PlanId) => { rootTaskId: TaskId; leadAgentId: AgentId } | undefined;
}

export type ToolCallInput = PolicyInput & { subject: Extract<PolicyInput['subject'], { kind: 'tool_call' }> };

/** A request is on what: to be invalidated, to be followed when giving up.*/
export interface Hold { readonly denialId?: string; readonly blockId?: string; readonly computerSessionId?: string }

const RECENT_DECISIONS = 20;
/** When the arrival is approved, the call to initiate the network has failed or was interrupted, giving the model a fixed sentence (Section 05 21)V-05-6). */
export const COMMAND_ALREADY_FAILED = '原命令已经失败，请重跑';

type CallFate = 'failed' | 'interrupted' | 'ok' | 'not_ok';

export const SYSTEM = { kind: 'system', module: 'policy' } as const;

export function draft<T extends EventType>(type: T, data: PayloadOf<T>, actor: EventDraft['actor'], scope: Scope, corr?: string): EventDraft {
  const out: EventDraft<T> = { type, provenance: 'observed', actor, scope, data };
  if (corr !== undefined) out.corr = corr;
  return out as EventDraft;
}

/** The prefix check is invalid: the other side is written in first, the whole batch is abandoned.*/
export function isGuardRejection(error: unknown): boolean {
  return error instanceof Error && error.name === 'JournalAppendError' && (error as Partial<JournalAppendError>).reason === 'guard';
}

export class Core {
  readonly state: PolicyState = initialState();
  readonly calls = new Map<ToolCallId, ToolCallInput>();
  readonly preActions = new Map<ToolCallId, ClassifiedAction[]>();
  readonly holds = new Map<ApprovalId, Hold>();
  /** Request in progress: You will terminate it first.*/
  readonly reviews = new Map<ApprovalId, AbortController>();
  /** Every one.Agent Most recently, 20 decisions were passed on to the Sub-Commission (Section 11 05).*/
  readonly recent = new Map<AgentId, RecentDecision[]>();
  /** "Only this time" was called off.policy.decided It's...toolCallId It's the one that takes the tools to rerun.onceReadable. */
  readonly onceUsed = new Map<ApprovalId, ToolCallId>();
  /** Take a look at the new event that you subscribe to when it is over (budget pause, 8.5); old records added at startup are not here.*/
  readonly watchers: ((event: EventEnvelope) => void)[] = [];
  readonly #waiters = new Map<ApprovalId, { resolve: (outcome: ApprovalOutcome) => void; reject: (error: unknown) => void }>();
  /** How did the tool call end? If the website is approved by failure, interrupted or the results fail, the results note will be fixed.*/
  readonly #callFate = new Map<ToolCallId, CallFate>();
  #queue: Promise<void> = Promise.resolve();

  readonly deps: PolicyDeps;

  /** Which one was pushed; the scriptures were written by yourself append And then, as someone else writes, they go in once.*/
  #head: Seq;
  readonly #from: Seq;

  constructor(deps: PolicyDeps) {
    this.deps = deps;
    this.#from = deps.journal.head();
    this.#head = this.#from;
    deps.journal.subscribe(this.#from, (event) => { this.ingest(event); });
  }

  /** On startup, start to determine the prefix: push the record before the starting point of the subscription (subscribe after the line).*/
  async restore(): Promise<void> {
    if (this.#from === 0) return;
    const world = this.world();
    for await (const event of this.deps.journal.read({ untilSeq: this.#from })) {
      apply(this.state, event, world);
      this.#noteOnce(event);
      this.#noteCall(event);
    }
  }

  ingest(event: EventEnvelope): void {
    if (event.seq <= this.#head) return;
    this.#head = event.seq;
    apply(this.state, event, this.world());
    this.#noteOnce(event);
    this.#noteCall(event);
    if (event.type === 'approval.resolved') this.#settle(event);
    for (const watch of this.watchers) watch(event);
  }

  /** First time, no change: later, the decision quotes the same approval, not this call again.*/
  noteOnceUsed(approvalId: ApprovalId, toolCallId: ToolCallId): void {
    if (!this.onceUsed.has(approvalId)) this.onceUsed.set(approvalId, toolCallId);
  }

  #noteOnce(event: EventEnvelope): void {
    if (event.type !== 'policy.decided') return;
    const data = event.data as PolicyDecidedData;
    if (data.decision !== 'allow' || data.approvalId === undefined || data.toolCallId === undefined) return;
    const approval = this.approval(data.approvalId);
    if (approval?.status.value !== 'approved' || approval.resolution?.scope !== 'once') return;
    if (approval.usedBy !== undefined && approval.usedBy !== event.seq) return;
    this.noteOnceUsed(data.approvalId, data.toolCallId);
  }

  serial<T>(work: () => Promise<T>): Promise<T> {
    const previous = this.#queue;
    let release = (): void => undefined;
    this.#queue = new Promise<void>((resolve) => { release = resolve; });
    return (async () => {
      await previous;
      try { return await work(); } finally { release(); }
    })();
  }

  world(): PolicyWorld {
    return this.deps.journal.view();
  }

  approval(approvalId: ApprovalId): ApprovalState | undefined {
    return this.world().approvals[approvalId];
  }

  approvals(): ApprovalState[] {
    return Object.values(this.world().approvals);
  }

  grants(): PolicyWorld['grants'][string][] {
    return Object.values(this.world().grants).filter((g) => g.status.value === 'active');
  }

  mode(): PolicyWorld['mode']['value'] {
    return this.world().mode.value;
  }

  async append(drafts: EventDraft[], opts?: AppendOptions<PolicyWorld>): Promise<EventEnvelope[]> {
    const written = await this.deps.journal.append(drafts, opts);
    for (const event of written) this.ingest(event);
    return written;
  }

  wait(approvalId: ApprovalId): Promise<ApprovalOutcome> {
    return new Promise((resolve, reject) => { this.#waiters.set(approvalId, { resolve, reject }); });
  }

  /** The reviewer in the back office didn't go in: let the party waiting for the result see the error, not wait.*/
  fail(approvalId: ApprovalId, error: unknown): void {
    const waiter = this.#waiters.get(approvalId);
    this.#waiters.delete(approvalId);
    waiter?.reject(error);
  }

  remember(agentId: AgentId, decision: RecentDecision): void {
    const list = [...(this.recent.get(agentId) ?? []), decision];
    this.recent.set(agentId, list.slice(-RECENT_DECISIONS));
  }

  ceilingFor(agentId: AgentId, rootTaskId?: TaskId): PermissionCeiling {
    const own = this.deps.agents.ceiling(agentId);
    const lead = rootTaskId === undefined ? undefined : this.deps.agents.lead(rootTaskId);
    if (lead === undefined || lead === agentId) return own;
    return effectiveCeiling(own, this.deps.agents.ceiling(lead));
  }

  view(who: Who): PolicyView<Grant, ApprovalState> {
    const onceApprovals = this.approvals().filter((a) => a.status.value === 'approved' && a.resolution?.scope === 'once' && a.usedBy === undefined);
    return {
      ...this.deps.base(who), mode: this.mode(), ceiling: this.ceilingFor(who.agentId, who.rootTaskId),
      grants: this.grants(), onceApprovals, settings: this.state.settings,
    };
  }

  #settle(event: EventEnvelope): void {
    const data = event.data as ApprovalResolvedData;
    if (this.approval(data.approvalId)?.resolution?.seq !== event.seq) return;
    this.reviews.get(data.approvalId)?.abort();
    const waiter = this.#waiters.get(data.approvalId);
    if (waiter === undefined) return;
    this.#waiters.delete(data.approvalId);
    const note = data.answer !== undefined && 'note' in data.answer ? data.answer.note : undefined;
    const agentText = this.#agentText(data);
    waiter.resolve({
      decision: data.decision, resolvedSeq: event.seq, agentText,
      ...(data.scope === undefined ? {} : { scope: data.scope }), ...(note === undefined ? {} : { note }),
    });
  }

  /** Just admit that the website is approved. The sandbox is running again. 6.4, not here.*/
  #agentText(data: ApprovalResolvedData): string {
    const text = outcomeText(data);
    if (data.decision !== 'approved' || text.includes(COMMAND_ALREADY_FAILED)) return text;
    const approval = this.approval(data.approvalId);
    const toolCallId = approval?.request.toolCallId;
    if (approval?.request.action.category !== 'site' || toolCallId === undefined) return text;
    const fate = this.#callFate.get(toolCallId);
    if (fate !== 'failed' && fate !== 'interrupted' && fate !== 'not_ok') return text;
    return `${text}。${COMMAND_ALREADY_FAILED}`;
  }

  #noteCall(event: EventEnvelope): void {
    if (event.type === 'tool.call_failed') this.#callFate.set((event.data as { toolCallId: ToolCallId }).toolCallId, 'failed');
    else if (event.type === 'tool.call_interrupted') this.#callFate.set((event.data as { toolCallId: ToolCallId }).toolCallId, 'interrupted');
    else if (event.type === 'tool.call_finished') {
      const data = event.data as { toolCallId: ToolCallId; ok: boolean };
      this.#callFate.set(data.toolCallId, data.ok ? 'ok' : 'not_ok');
    }
  }
}

function outcomeText(data: ApprovalResolvedData): string {
  switch (data.decision) {
    case 'approved': return data.by === 'grant' ? '已批准：新的授权覆盖了这个操作' : '已批准';
    case 'done': return '用户已在电脑上亲手完成';
    case 'denied':
      if (data.reviewer?.failed !== undefined) return '代审没有结论，这一步没有执行';
      return data.handover === 'user_declined' ? '用户不做这一步' : '被拒绝';
    case 'aborted': return `已作废：${data.abortReason ?? ''}`;
  }
}
