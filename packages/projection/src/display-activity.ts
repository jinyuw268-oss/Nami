// Show activity (01 § 7.3): Status +now♪ Every one ♪Agent The state and underlying event serial number on the image. Pure function; interface and service end with the same (01 Section 7.1).
// Phase 1: agents, banners.fullAccess, connection Phase 2 taskClaims (01 Section 7.3; comparison 04b Section 6.4 and WorldState.statusClaims).
// The planned workspaces, the connection, the lines of dialogue, the action to be broadcast, will be filled.
// The label is not spelled here (01 at the beginning of Section 7.3): error It's...summary Yes 03 Fixed phrase in column "Summary" of Section 6.1 (by kind Check. No reading.ModelText) 07, eucurate.
//
// Provisionally (01,03 unwritten, report to architect):
// 1 Failed model call is the basis for the error, only here Agent The current (maximum number) assignment is still counted; kind Yes cancelled, interrupted. (01 Section 4.1.
//    Current Assignment failed Same error: Summary gives priority to the phrases called by the failed model (error.kind=model And...modelCallId) or else error.message (It's a regular string)
// 2 Error retryAt Only in comparison now Later; not until the call is not yet available."N Try again in seconds, by 07, showing "in the process of retrying."now The only place that affects.
// 3 Disconnect (connection.state=disconnected, local interface 01 Section 4.1, several types of "work" (still model responses, output, implementation tools, external providers doing between two steps)
//    Change it to "All"unreachable (not confirmed) no more work in progress (receivable 1-4); the rest (waiting approval, waiting, error, completion, free) remain as is... on the basis and starting point.
// 4 External providers: delegated provider No, it's not.builtin','fake'Even if (04 Section 2: Third party written "plugin/name".
// 5 Outputs completed are derived from the mandate assigned artifacts (assignment.completed Not listed in the list of outputs AssignmentState Ree: when the mission is over, back to free time.
// Until you decide: Assignment interrupted Time reason=interrupted; ongoing assignment when root assignment is suspended (paused Mark) Press root.paused Reasons for the budget, interrupted, user→paused).
// Seven. One.Agent There are more than one assignment than the one with the largest serial number.
import type {
  AgentId, ApprovalId, ArtifactId, AssignmentId, ComputerSessionId, EpochMs, ModelCallId, ModelFailureKind, PlanId, Seq, StatusClaim, TaskId, ToolCallId, WaitTarget,
} from '@product/protocol';
import type { WorldState } from './world.js';
import type { Tracked } from './tracked.js';
import type { AgentState } from './rules/agents.js';
import type { ApprovalState } from './rules/approvals.js';
import type { AssignmentState } from './rules/assignments.js';
import { sortedValues } from './rules/core.js';
import type { ModelCallState } from './rules/model-calls.js';
import type { StatusClaimState } from './rules/status-claims.js';
import type { TaskState } from './rules/tasks.js';
import type { ToolCallState } from './rules/tool-calls.js';

export type DisplayActivity =
  | { kind: 'planned'; planId: PlanId; itemId: string }
  | { kind: 'idle' }
  | { kind: 'awaiting_model'; callId: ModelCallId }
  | { kind: 'streaming'; callId: ModelCallId; flowing: boolean }
  | { kind: 'running_tool'; toolCallId: ToolCallId; summary: string }
  | { kind: 'working' }
  | { kind: 'awaiting_approval'; approvalId: ApprovalId }
  | { kind: 'waiting'; on: WaitTarget[] }
  | { kind: 'paused_by_user'; computerSessionId: ComputerSessionId }
  | { kind: 'error'; summary: string; failureKind?: ModelFailureKind; retryAt?: EpochMs }
  | { kind: 'outsourced'; assignmentId: AssignmentId; providerId: string }
  | { kind: 'done'; artifacts: ArtifactId[] }
  /** The Internet is a non-existent service, and the Internet is a non-profit.Agent The real state of affairs is unknown.*/
  | { kind: 'unreachable' };

export interface AgentDisplay {
  agentId: AgentId;
  activity: Tracked<DisplayActivity>;
  /** Time start: wait for model responses, implementation tools, awaiting approval; nothing else.*/
  timerSince?: EpochMs;
}

export type ConnectionView = { state: 'connected' } | { state: 'disconnected'; lastUpdateAt: EpochMs };

export interface DisplayState {
  agents: Record<AgentId, AgentDisplay>;
  banners: { fullAccess: Tracked<boolean> };
  connection: ConnectionView;
  /** (i) The description of the supervisor in case of inconsistency with the record (01 Section 7.3; 04b Section 6.4.*/
  taskClaims: Record<TaskId, string>;
}

/** Show = Status + Now.now (a) only affects the time-class display; connection It's the interface local connection status.*/
export type DeriveDisplay = (state: Readonly<WorldState>, now: EpochMs, connection?: ConnectionView) => DisplayState;

/** 03 Section 6.1, column headed "Summary".*/
const FAILURE_SUMMARY: Readonly<Record<ModelFailureKind, string>> = {
  network: '模型连接中断', timeout: '模型连接中断', rate_limit: '被服务商限流', overloaded: '服务商繁忙',
  quota: '余额不足或已到花费上限', auth: '密钥无效或没有权限', not_found: '找不到这个模型或地址',
  invalid_request: '请求被服务商拒绝（参数不兼容）', context_overflow: '输入超过模型上下文', refused: '服务商拒绝了这次请求',
  protocol: '无法解析服务商的返回（兼容问题）', http: '服务商返回错误', missing_credentials: '未配置密钥',
  config_incomplete: '模型配置不完整', capability_missing: '该模型不支持看图或调用工具',
  cancelled: '已取消', interrupted: '因本机服务重启而中断',
};

const WORKING_KINDS: ReadonlySet<DisplayActivity['kind']> = new Set(['awaiting_model', 'streaming', 'running_tool', 'working', 'outsourced']);
const OPEN_APPROVAL: ReadonlySet<string> = new Set(['reviewing', 'pending']);
const ROOT_ENDED: ReadonlySet<string> = new Set(['completed', 'failed', 'stopped', 'cancelled']);
const IN_PROGRESS: ReadonlySet<string> = new Set(['running', 'waiting']);
const NOT_OUTSOURCED: ReadonlySet<string> = new Set(['builtin', 'fake']);

interface Source { readonly since: EpochMs; readonly basis: readonly Seq[] }
interface Picked { activity: DisplayActivity; since: EpochMs; basis: Seq[]; timerSince?: EpochMs }

/** The starting point is the last of the parts; based on the combination of the components, set by serial number.*/
function pick(activity: DisplayActivity, sources: readonly Source[], timerSince?: EpochMs): Picked {
  const basis = new Set<Seq>();
  let since = 0;
  for (const source of sources) {
    if (source.since > since) since = source.since;
    for (const seq of source.basis) basis.add(seq);
  }
  return { activity, since, basis: [...basis].sort((a, b) => a - b), ...(timerSince === undefined ? {} : { timerSince }) };
}

function latest<T>(items: readonly T[], seqOf: (item: T) => Seq): T | undefined {
  let best: T | undefined;
  for (const item of items) if (best === undefined || seqOf(item) > seqOf(best)) best = item;
  return best;
}

function earliest<T>(items: readonly T[], seqOf: (item: T) => Seq): T | undefined {
  let best: T | undefined;
  for (const item of items) if (best === undefined || seqOf(item) < seqOf(best)) best = item;
  return best;
}

function failureSource(call: ModelCallState): Source {
  return { since: call.status.since, basis: [...call.status.basis, ...(call.failure?.basis ?? [])] };
}

function modelError(call: ModelCallState, now: EpochMs): Picked | undefined {
  const failure = call.failure;
  if (call.status.value !== 'failed' || failure === undefined || failure.kind === 'cancelled' || failure.kind === 'interrupted') return undefined;
  const retryAt = failure.retryAt !== undefined && failure.retryAt > now ? failure.retryAt : undefined;
  return pick({
    kind: 'error', summary: FAILURE_SUMMARY[failure.kind], failureKind: failure.kind, ...(retryAt === undefined ? {} : { retryAt }),
  }, [failureSource(call)]);
}

function derive(world: Readonly<WorldState>, agent: AgentState, now: EpochMs): Picked {
  const agentId = agent.spec.value.agentId;
  const idle = (current: AssignmentState | undefined): Picked => pick({ kind: 'idle' }, [current?.status ?? agent.spec]);

  if (agent.takeover.value !== null) return pick({ kind: 'paused_by_user', computerSessionId: agent.takeover.value.computerSessionId }, [agent.takeover]);

  const openApprovals = sortedValues(world.approvals).filter(
    (approval: ApprovalState) => approval.request.agentId === agentId && OPEN_APPROVAL.has(approval.status.value),
  );
  const approval = earliest(openApprovals, (item) => item.requestedSeq);
  if (approval !== undefined) {
    return pick({ kind: 'awaiting_approval', approvalId: approval.approvalId }, [{ since: approval.requestedAt, basis: [approval.requestedSeq] }, approval.status], approval.requestedAt);
  }

  // TODO (P1-09-B4-2 One Agent There are a few assignments that you're looking at.seq The biggest one; Stage 2 is re-choice when you're on a parallel assignment.
  const current = latest(sortedValues(world.assignments).filter((asg) => asg.assigneeAgentId === agentId), (asg) => asg.seq);
  if (current === undefined) return idle(undefined);
  const status = current.status.value;
  const calls = sortedValues(world.modelCalls).filter(
    (call: ModelCallState) => call.agentId === agentId && (call.assignmentId === undefined || call.assignmentId === current.assignmentId),
  );
  const lastCall = latest(calls, (call) => call.seq);

  if (status === 'failed') {
    const failedCall = current.error?.modelCallId === undefined ? undefined : world.modelCalls[current.error.modelCallId];
    const fromCall = failedCall === undefined ? undefined : modelError(failedCall, now);
    if (fromCall !== undefined) return pick(fromCall.activity, [current.status, { since: fromCall.since, basis: fromCall.basis }]);
    return pick({ kind: 'error', summary: current.error?.message ?? '委派失败' }, [current.status]);
  }
  if (status === 'interrupted') return pick({ kind: 'waiting', on: [{ kind: 'user_decision', reason: 'interrupted' }] }, [current.status]);
  if (IN_PROGRESS.has(status) && current.paused) {
    const root = world.tasks[current.rootTaskId]?.root;
    const reason = root?.paused.value ?? 'user';
    return pick({ kind: 'waiting', on: [{ kind: 'user_decision', reason: reason === 'user' ? 'paused' : reason }] }, root === undefined ? [current.status] : [current.status, root.paused]);
  }
  if (status === 'waiting') {
    const waits = sortedValues(agent.waits).filter((wait) => wait.assignmentId === current.assignmentId).sort((a, b) => a.seq - b.seq);
    return pick({ kind: 'waiting', on: waits.map((wait) => wait.on) }, [current.status, ...waits.map((wait) => ({ since: wait.since, basis: [wait.seq] }))]);
  }
  if (status === 'completed') {
    const task = world.tasks[current.taskId];
    const rootTask = world.tasks[current.rootTaskId];
    if (rootTask !== undefined && ROOT_ENDED.has(rootTask.status.value)) return idle(current);
    return pick({ kind: 'done', artifacts: task === undefined ? [] : [...task.artifacts.value] }, task === undefined ? [current.status] : [current.status, task.artifacts]);
  }
  if (status !== 'running') return idle(current);

  // In progress: Error > execution tool > model response > external provider between > two steps (01 priority in Section 7.3)
  const error = lastCall === undefined ? undefined : modelError(lastCall, now);
  if (error !== undefined) return pick(error.activity, [{ since: error.since, basis: error.basis }]);
  const running = earliest(
    sortedValues(world.toolCalls).filter((call: ToolCallState) => call.agentId === agentId && call.assignmentId === current.assignmentId && call.status.value === 'running'),
    (call) => call.seq,
  );
  if (running !== undefined) return pick({ kind: 'running_tool', toolCallId: running.toolCallId, summary: running.summary }, [running.status], running.status.since);
  if (lastCall !== undefined && lastCall.status.value === 'streaming') {
    return pick({ kind: 'streaming', callId: lastCall.callId, flowing: lastCall.flowing.value }, [lastCall.status, lastCall.flowing]);
  }
  if (lastCall !== undefined && lastCall.status.value === 'awaiting_output') {
    return pick({ kind: 'awaiting_model', callId: lastCall.callId }, [lastCall.status], lastCall.status.since);
  }
  if (!NOT_OUTSOURCED.has(current.provider)) return pick({ kind: 'outsourced', assignmentId: current.assignmentId, providerId: current.provider }, [current.status]);
  const ended: Source[] = [
    ...calls.map((call) => call.status),
    ...sortedValues(world.toolCalls).filter((call) => call.agentId === agentId && call.assignmentId === current.assignmentId).map((call) => call.status),
  ];
  const lastEnded = latest(ended, (source) => source.since);
  return pick({ kind: 'working' }, lastEnded === undefined ? [current.status, agent.seat] : [current.status, agent.seat, lastEnded]);
}

/** 04b Section 6.4: Whether the claim is consistent with the true state of the mission; inconsistency is the pointer.*/
function claimMatches(claimed: StatusClaim['status'], task: TaskState): boolean {
  const status = task.status.value;
  if (claimed === 'completed') return status === 'completed';
  if (claimed === 'failed') return status === 'failed' || status === 'stopped';
  if (claimed === 'in_progress') return status === 'pending' || status === 'ready' || status === 'running';
  return task.blockedBy.value.length > 0;
}

function claimNote(claimed: StatusClaimState, task: TaskState | undefined): string | undefined {
  if (task === undefined) return '主管自述了不存在的任务';
  if (claimMatches(claimed.status, task)) return undefined;
  if (claimed.status === 'completed') return '主管称已完成，记录中没有完成事件';
  return '主管自述（未核实）与记录不一致';
}

function deriveTaskClaims(world: Readonly<WorldState>): Record<TaskId, string> {
  const out: Record<TaskId, string> = {};
  for (const claimed of sortedValues(world.statusClaims)) {
    const note = claimNote(claimed, world.tasks[claimed.taskId]);
    if (note !== undefined) out[claimed.taskId] = note;
  }
  return out;
}

export const deriveDisplay: DeriveDisplay = (world, now, connection = { state: 'connected' }) => {
  const agents: Record<AgentId, AgentDisplay> = {};
  for (const agent of sortedValues(world.agents)) {
    const agentId = agent.spec.value.agentId;
    const picked = derive(world, agent, now);
    const unreachable = connection.state === 'disconnected' && WORKING_KINDS.has(picked.activity.kind);
    agents[agentId] = {
      agentId,
      activity: { value: unreachable ? { kind: 'unreachable' } : picked.activity, since: picked.since, basis: picked.basis },
      ...(picked.timerSince === undefined || unreachable ? {} : { timerSince: picked.timerSince }),
    };
  }
  return {
    agents, connection, taskClaims: deriveTaskClaims(world),
    banners: { fullAccess: { value: world.mode.value === 'full_access', since: world.mode.since, basis: [...world.mode.basis] } },
  };
};
