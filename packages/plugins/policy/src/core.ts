// 引擎的共享部分：读推算、写事件、等回答的人、一次只处理一件；回答只生效一次靠写入前提检查（8.2）。
import type {
  AgentId, ApprovalId, ApprovalResolvedData, ClassifiedAction, EventDraft, EventEnvelope, EventType, Grant, Layer, PayloadOf, PermissionCeiling, PlanId,
  PolicyDecidedData, Scope, Seq, TaskId, ToolCallId,
} from '@product/protocol';
import type { AppendOptions, ApprovalOutcome, Clock, IdGenerator, Journal, JournalAppendError, PolicyInput, PolicyView, Reviewer } from '@product/contracts';
import { effectiveCeiling } from './pure/ceiling.js';
import type { Who } from './pure/grants.js';
import type { RecentDecision } from './reviewer.js';
import { apply, initialState, type ApprovalState, type PolicyState, type PolicyWorld } from './state.js';

/** 方案的事实（04b 给）：负责人、每项要的网站与层、要的上限。 */
export interface PlanFacts {
  readonly leadAgentId: AgentId; readonly rootTaskId: TaskId;
  readonly items: readonly { readonly itemId: string; readonly sites: readonly string[]; readonly layers: readonly Layer[]; readonly requested?: PermissionCeiling }[];
}

export interface PolicyDeps {
  /** 插件拿到的是 Journal<WorldState>；引擎只读其中的审批、授权、档位。 */
  readonly journal: Journal<PolicyWorld>;
  readonly ids: IdGenerator;
  /** 只用于代审的 60 秒（8.3）；等你回答的请求不计时。 */
  readonly clock: Clock;
  /** “模型代审”位置的担任者；没有时请求一律给你。每次用时读，插件给的是取扩展点的 getter。 */
  readonly reviewer?: Reviewer | undefined;
  /** 判定视图里来自启动参数和推算的其余部分；档位、上限、授权、“只这一次”、设置由引擎给。 */
  readonly base: (who: Who) => Omit<PolicyView, 'mode' | 'ceiling' | 'grants' | 'onceApprovals' | 'settings'>;
  /** Agent 自己的上限、根任务的负责人（04 给）；parent/children 给 7.2 压回写入找受影响组合。 */
  readonly agents: {
    ceiling(agentId: AgentId): PermissionCeiling;
    lead(rootTaskId: TaskId): AgentId | undefined;
    parentOf?(agentId: AgentId): AgentId | undefined;
    childrenOf?(leadAgentId: AgentId): readonly AgentId[];
  };
  /** 找不到时说清是没有这个方案还是没有这个版本（previewPlan 据此带 details.missing）。 */
  readonly plan?: (planId: PlanId, revision: number) => PlanFacts | { missing: 'plan' | 'revision' };
  /** plan.confirmed 后找方案根任务与负责人（7.2）；没有时跳过方案触发的压回写入。 */
  readonly planRoot?: (planId: PlanId) => { rootTaskId: TaskId; leadAgentId: AgentId } | undefined;
}

export type ToolCallInput = PolicyInput & { subject: Extract<PolicyInput['subject'], { kind: 'tool_call' }> };

/** 一条请求挂在什么上：作废、放弃时按它找。 */
export interface Hold { readonly denialId?: string; readonly blockId?: string; readonly computerSessionId?: string }

const RECENT_DECISIONS = 20;
/** 批准到达时，发起这次联网的调用已经失败或被打断，给模型的固定一句（05 第 21 节 V-05-6）。 */
export const COMMAND_ALREADY_FAILED = '原命令已经失败，请重跑';

type CallFate = 'failed' | 'interrupted' | 'ok' | 'not_ok';

export const SYSTEM = { kind: 'system', module: 'policy' } as const;

export function draft<T extends EventType>(type: T, data: PayloadOf<T>, actor: EventDraft['actor'], scope: Scope, corr?: string): EventDraft {
  const out: EventDraft<T> = { type, provenance: 'observed', actor, scope, data };
  if (corr !== undefined) out.corr = corr;
  return out as EventDraft;
}

/** 写入前提检查不成立：别处（另一个实例、你、代审）先写进去了，整批放弃。 */
export function isGuardRejection(error: unknown): boolean {
  return error instanceof Error && error.name === 'JournalAppendError' && (error as Partial<JournalAppendError>).reason === 'guard';
}

export class Core {
  readonly state: PolicyState = initialState();
  readonly calls = new Map<ToolCallId, ToolCallInput>();
  readonly preActions = new Map<ToolCallId, ClassifiedAction[]>();
  readonly holds = new Map<ApprovalId, Hold>();
  /** 正在代审的请求：你先回答时中止它。 */
  readonly reviews = new Map<ApprovalId, AbortController>();
  /** 每个 Agent 最近 20 条判定，给代审（05 第 11 节）。 */
  readonly recent = new Map<AgentId, RecentDecision[]>();
  /** “只这一次”被哪次调用用掉（policy.decided 的 toolCallId）。文件工具的重跑还要靠它拿 onceReadable。 */
  readonly onceUsed = new Map<ApprovalId, ToolCallId>();
  /** 订阅到的新事件推完以后各看一眼（预算暂停要问，8.5）；启动时补推的旧记录不经过这里。 */
  readonly watchers: ((event: EventEnvelope) => void)[] = [];
  readonly #waiters = new Map<ApprovalId, { resolve: (outcome: ApprovalOutcome) => void; reject: (error: unknown) => void }>();
  /** 工具调用已经怎么结束。批准网站时若是失败、被打断或结果不成功，结果说明里带上那句固定的话。 */
  readonly #callFate = new Map<ToolCallId, CallFate>();
  #queue: Promise<void> = Promise.resolve();

  readonly deps: PolicyDeps;

  /** 推到了哪一条；自己写的经 append、别人写的经订阅，各进一次。 */
  #head: Seq;
  readonly #from: Seq;

  constructor(deps: PolicyDeps) {
    this.deps = deps;
    this.#from = deps.journal.head();
    this.#head = this.#from;
    deps.journal.subscribe(this.#from, (event) => { this.ingest(event); });
  }

  /** 启动时、开始判定之前调：把订阅起点以前的记录推一遍（订阅只管之后的）。 */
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

  /** 第一次记下就不再改：后来的判定引用同一条批准，不算这次调用再用一次。 */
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

  /** 后台的代审写不进去：让等结果的一方看到这个错，而不是一直等。 */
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

  /** 只认网站批准（代理挂起的联网）。出沙箱重跑仍走 6.4，不在这里加这句话。 */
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
