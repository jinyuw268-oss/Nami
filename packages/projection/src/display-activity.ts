// 显示活动（01 第 7.3 节）：状态 + now → 每个 Agent 在画面上的状态和依据的事件序号。纯函数；界面和服务端用同一份（01 第 7.1 节）。
// 阶段 1：agents、banners.fullAccess、connection。阶段 2 起加 taskClaims（01 第 7.3 节；对照 04b 第 6.4 节与 WorldState.statusClaims）。
// 计划中的工位、交接连线、对话线、待播动作仍后补。
// 标签不在这里拼（01 第 7.3 节开头）：error 的 summary 是 03 第 6.1 节“摘要”一栏的固定短语（按 kind 查表，不读 ModelText），07 可润色。
//
// 暂定的几处（01、03 没写清，报告里列给架构师）：
// ① 失败的模型调用是出错的依据，只在这个 Agent 当前（序号最大）的委派还在进行时算；kind 为 cancelled、interrupted 的不进入出错（01 第 4.1 节）。
//    当前委派 failed 时同样出错：摘要优先取失败的模型调用的短语（error.kind=model 且带 modelCallId），否则用 error.message（它是普通字符串）。
// ② 出错的 retryAt 只在比 now 晚时给；到点还没有新调用时不再写“N 秒后重试”，由 07 显示“正在重试”。这是 now 唯一影响的地方。
// ③ 断开（connection.state=disconnected，界面本地，01 第 4.1 节）时，“在工作”的几种（等模型回复、输出中、执行工具、外部提供者在做、两步之间）
//    一律改成 unreachable（无法确认），不再显示在工作（验收 1-4）；其余（等批准、等待、出错、完成、空闲）照旧。依据和起点不变。
// ④ 外部提供者：委派的 provider 不是 'builtin'、'fake' 就算（04 第 2 节：第三方写成“插件/名字”）。
// ⑤ 完成的产出取委派所属任务的 artifacts（assignment.completed 的产出清单不在 AssignmentState 里）；根任务已结束则回到空闲。
// ⑥ 等你决定：委派 interrupted 时 reason=interrupted；根任务暂停时进行中的委派（paused 标记）按 root.paused 的原因（budget、interrupted、user→paused）。
// ⑦ 一个 Agent 有多个委派时只看序号最大的那个。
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
  /** 暂定：界面与本机服务断开，Agent 的真实状态不知道（不是空闲，也不是在工作）。 */
  | { kind: 'unreachable' };

export interface AgentDisplay {
  agentId: AgentId;
  activity: Tracked<DisplayActivity>;
  /** 计时起点：等模型回复、执行工具、等待批准；别的没有。 */
  timerSince?: EpochMs;
}

export type ConnectionView = { state: 'connected' } | { state: 'disconnected'; lastUpdateAt: EpochMs };

export interface DisplayState {
  agents: Record<AgentId, AgentDisplay>;
  banners: { fullAccess: Tracked<boolean> };
  connection: ConnectionView;
  /** 主管自述与记录不一致时的标注（01 第 7.3 节；04b 第 6.4 节）。 */
  taskClaims: Record<TaskId, string>;
}

/** 显示 = 状态 + 现在。now 只影响计时类显示；connection 是界面本地的连接状态（01 第 4.1 节“与本机服务断开”）。 */
export type DeriveDisplay = (state: Readonly<WorldState>, now: EpochMs, connection?: ConnectionView) => DisplayState;

/** 03 第 6.1 节“摘要”一栏。 */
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

/** 起点取各部分里最晚的；依据是各部分依据的并集，按序号排好。 */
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

  // TODO(P1-09-B4-2): 一个 Agent 同时有几条委派时只看 seq 最大的那条；阶段 2 做并行委派时要重新定怎么选。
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

  // 进行中：出错 > 执行工具 > 模型输出中 > 等模型回复 > 外部提供者在做 > 两步之间（01 第 7.3 节的优先级）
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

/** 04b 第 6.4 节：声称与任务真状态是否一致；不一致才给出标注。 */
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
