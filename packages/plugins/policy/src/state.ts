// 审批、授权、档位读 B 的推算（WorldState，05 第 13.1 节）；推算里没有的两样由引擎自己从记录推：设置、代审拦下的次数。
// PolicyWorld 只写引擎读的那几个字段，WorldState 按结构就能用（policy 不为几个类型依赖 projection）。
import type {
  ApprovalMode, ApprovalRequest, ApprovalResolvedData, DeclaredEffect, EpochMs, EventEnvelope, EventType, Grant, PayloadOf, PolicySettings, Seq, TaskId,
} from '@product/protocol';

export interface Tracked<T> { value: T; since: EpochMs; basis: Seq[] }

export interface ApprovalState {
  approvalId: ApprovalRequest['approvalId']; request: ApprovalRequest; requestedSeq: Seq;
  /** approval.requested 的 ts：“已等”从这里算，代审交回你时不重算。 */
  requestedAt: EpochMs;
  status: Tracked<'reviewing' | 'pending' | 'approved' | 'denied' | 'done' | 'aborted'>;
  resolution?: ApprovalResolvedData & { seq: Seq };
  usedBy?: Seq;
}

/** H1 只读根任务是否进行中／何时创建、结束（05 第 2.5 节；结构兼容 projection TaskState）。 */
export interface PolicyTaskView {
  parentId: TaskId | null;
  rootTaskId: TaskId;
  ts: EpochMs;
  status: { value: string; since: EpochMs };
  root?: object;
}

export interface PolicyWorld {
  approvals: Readonly<Record<string, ApprovalState>>;
  grants: Readonly<Record<string, Grant & { status: { value: 'active' | 'revoked' } }>>;
  mode: { value: ApprovalMode; since?: EpochMs };
  /** 派发前复核取模型自报的作用（04b 第 15 节 ToolCallState）。 */
  toolCalls: Readonly<Record<string, { declaredEffect?: DeclaredEffect }>>;
  /** 根任务先结束判 H1 到期时读；没有推算任务分区时当空表。 */
  tasks?: Readonly<Record<string, PolicyTaskView>>;
}

export interface PolicyState {
  settings: PolicySettings;
  /** 每个根任务里代审拦下的次数：row 连续、total 累计（05 第 11 节）。 */
  blocks: Map<TaskId, { row: number; total: number }>;
}

/** 13.1 的默认设置。 */
export const DEFAULT_SETTINGS: PolicySettings = {
  timeouts: { reviewerMs: 60_000 },
  pauseOnUserInput: true, reviewer: { enabled: false }, hardening: { fullAccessExpiry: false, phoneLowRiskOnly: false }, readOnlyPluginTools: [],
};

export const initialState = (): PolicyState => ({ settings: DEFAULT_SETTINGS, blocks: new Map() });

function is<T extends EventType>(event: EventEnvelope, type: T): event is EventEnvelope<T> & { data: PayloadOf<T> } {
  return event.type === type;
}

const WAITING: ReadonlySet<string> = new Set(['reviewing', 'pending']);

/** 连续 3 次、累计 20 次交回你；两个数不进设置（05 第 11 节）。 */
export const BLOCKS = { row: 3, total: 20 } as const;

function count(state: PolicyState, approval: ApprovalState, next: (b: { row: number; total: number }) => { row: number; total: number }): void {
  const root = approval.request.rootTaskId;
  if (root !== undefined) state.blocks.set(root, next(state.blocks.get(root) ?? { row: 0, total: 0 }));
}

/** 这一次再被拦就到数了：改写 approval.escalated（repeated_blocks）。 */
export function blockEscalates(state: PolicyState, root: TaskId | undefined): boolean {
  const b = root === undefined ? undefined : state.blocks.get(root);
  return b !== undefined && (b.row + 1 >= BLOCKS.row || b.total + 1 >= BLOCKS.total);
}

/** world 是推算这条事件之后的状态；交回只会发生在代审中的请求上，结论只算真正定下它的那一条。 */
export function apply(state: PolicyState, event: EventEnvelope, world: PolicyWorld): void {
  if (is(event, 'policy.settings_changed')) state.settings = { ...state.settings, ...event.data.changes };
  else if (is(event, 'approval.escalated')) {
    const approval = world.approvals[event.data.approvalId];
    if (approval?.request.route !== 'reviewer') return;
    count(state, approval, (b) => event.data.reason === 'escalate' ? { row: 0, total: b.total } : { row: 0, total: b.total + 1 >= BLOCKS.total ? 0 : b.total + 1 });
  } else if (is(event, 'approval.resolved')) {
    const approval = world.approvals[event.data.approvalId];
    if (approval?.resolution?.seq !== event.seq) return;
    const { by, decision } = event.data;
    if (by === 'reviewer') count(state, approval, (b) => decision === 'denied' ? { row: b.row + 1, total: b.total + 1 } : { row: 0, total: b.total });
    else if (by === 'user') count(state, approval, (b) => ({ row: 0, total: b.total }));
  }
}

export const isWaiting = (approval: ApprovalState): boolean => WAITING.has(approval.status.value);
