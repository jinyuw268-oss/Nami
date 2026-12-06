// Approval, authorization, slot reading.B The extrapolation (in thousands of years)WorldState 05 Section 13.1; two things that are not in the calculations are pushed from the record by the engine itself: the number of times that the review is stopped.
// PolicyWorld The only ones that are written are the ones that the engine reads.WorldState Use the structure.policy Not dependent for several types projection).
import type {
  ApprovalMode, ApprovalRequest, ApprovalResolvedData, DeclaredEffect, EpochMs, EventEnvelope, EventType, Grant, PayloadOf, PolicySettings, Seq, TaskId,
} from '@product/protocol';

export interface Tracked<T> { value: T; since: EpochMs; basis: Seq[] }

export interface ApprovalState {
  approvalId: ApprovalRequest['approvalId']; request: ApprovalRequest; requestedSeq: Seq;
  /** approval.requested It's...ts"Waiting" counts from here, and when the trial is returned, it doesn't recalculate.*/
  requestedAt: EpochMs;
  status: Tracked<'reviewing' | 'pending' | 'approved' | 'denied' | 'done' | 'aborted'>;
  resolution?: ApprovalResolvedData & { seq: Seq };
  usedBy?: Seq;
}

/** H1 Read root only whether/when the task is being created and ends (05 Section 2.5; structure compatibility)projection TaskState). */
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
  /** The role of the model is self-reported before sending it.04b Section 15 ToolCallState). */
  toolCalls: Readonly<Record<string, { declaredEffect?: DeclaredEffect }>>;
  /** The Root mission is over.H1 Read on expiry; empty watch when task partition is not extrapolated.*/
  tasks?: Readonly<Record<string, PolicyTaskView>>;
}

export interface PolicyState {
  settings: PolicySettings;
  /** Number of times each mission was stopped by the deputy: row The next day, total Cumulative (Section 11 05 ). 5*/
  blocks: Map<TaskId, { row: number; total: number }>;
}

/** Default settings for 13.1*/
export const DEFAULT_SETTINGS: PolicySettings = {
  timeouts: { reviewerMs: 60_000 },
  pauseOnUserInput: true, reviewer: { enabled: false }, hardening: { fullAccessExpiry: false, phoneLowRiskOnly: false }, readOnlyPluginTools: [],
};

export const initialState = (): PolicyState => ({ settings: DEFAULT_SETTINGS, blocks: new Map() });

function is<T extends EventType>(event: EventEnvelope, type: T): event is EventEnvelope<T> & { data: PayloadOf<T> } {
  return event.type === type;
}

const WAITING: ReadonlySet<string> = new Set(['reviewing', 'pending']);

/** Three consecutive times, 20 cumulative times back; two numbers not in set (05 § 11).*/
export const BLOCKS = { row: 3, total: 20 } as const;

function count(state: PolicyState, approval: ApprovalState, next: (b: { row: number; total: number }) => { row: number; total: number }): void {
  const root = approval.request.rootTaskId;
  if (root !== undefined) state.blocks.set(root, next(state.blocks.get(root) ?? { row: 0, total: 0 }));
}

/** This time it's over: rewrite.approval.escalated (repeated_blocks). */
export function blockEscalates(state: PolicyState, root: TaskId | undefined): boolean {
  const b = root === undefined ? undefined : state.blocks.get(root);
  return b !== undefined && (b.row + 1 >= BLOCKS.row || b.total + 1 >= BLOCKS.total);
}

/** world It's the post-includement state; return will only take place in the context of the plea of the trial, and the conclusion is only the one that really defined it.*/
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
