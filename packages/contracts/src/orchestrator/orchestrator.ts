// 协作编排（04b 第 14 节）：位置“协作编排”（00 第 4.2 节、02 第 5.1 节的 orchestrator），首版只由内置插件担任（04 第 1.4 节）。
// 你的操作由 08 的路由调用这些方法；actor 由 08 按凭据填写，Agent 调不到这里。
import type {
  ActorRef, AgentId, BudgetInput, AgentRole, AssignmentId, ComputerSessionId, EpochMs, JsonValue, Layer, MessageId, ModelRef, PlanChange, PlanId, ScheduleId,
  ScheduleSpec, Seq, StopTarget, TaskId, TeamSpec, TeamTemplateId, UsedWorkspace, UserAttachmentInput,
} from '@product/protocol';
import type { AgentSpec } from '../runtime/index.js';

export interface Orchestrator {
  /** taskId 由客户端给（08 的幂等）。 */
  createRootTask(input: { taskId: TaskId } & CreateRootTaskInput, actor: ActorRef): Promise<TaskId>;
  revisePlan(planId: PlanId, baseRevision: number, changes: PlanChange[], actor: ActorRef): Promise<number>;
  confirmPlan(planId: PlanId, revision: number, actor: ActorRef): Promise<void>;
  discardPlan(planId: PlanId, actor: ActorRef): Promise<void>;
  /**
 * 08 的 agent.update（PATCH /agents/{agentId}）：改在职 Agent 的配置（04 第 2.2 节；04b 第 14 节）。
 * changes 形状同 agent.updated（不含 agentId、origin）；存盘的 permissionCeiling 可高于负责人，压回由 05 写 policy.ceiling_applied。
*/
  updateAgent(
    input: { agentId: AgentId; changes: Partial<Omit<AgentSpec, 'agentId' | 'origin'>> },
    actor: ActorRef,
  ): Promise<void>;
  addInstruction(
    input: { agentId: AgentId; text: string; target?: { assignmentId: AssignmentId } | { taskId: TaskId }; urgent?: boolean; userAttachments?: UserAttachmentInput[] },
    actor: ActorRef,
  ): Promise<Seq>;
  /** messageId 由客户端给；inReplyTo 是被回答的提问。带附件时 body 可以是空的（04b 第 2.6 节）。 */
  answer(input: { messageId: MessageId; inReplyTo: MessageId; body: string; userAttachments?: UserAttachmentInput[] }, actor: ActorRef): Promise<MessageId>;
  stop(target: StopTarget, actor: ActorRef): Promise<void>;
  /** 守卫：当前负责人仍是 fromAgentId。 */
  reassign(
    input: {
      taskId: TaskId; fromAgentId: AgentId;
      to: AgentId | { name: string; role: AgentRole; modelRef: ModelRef; layers: Layer[] };
      carryOver: 'evidence' | 'none';
    },
    actor: ActorRef,
  ): Promise<AssignmentId | null>;
  retry(input: { taskId: TaskId; modelRef?: ModelRef }, actor: ActorRef): Promise<AssignmentId>;
  cancelTask(taskId: TaskId, actor: ActorRef): Promise<void>;
  pause(rootTaskId: TaskId, actor: ActorRef): Promise<void>;
  resume(rootTaskId: TaskId, actor: ActorRef): Promise<void>;
  /** actor 也可以是 { kind: 'system', module: 'exec' }：你一动鼠标键盘就暂停（06 第 6.6 节）。 */
  takeover(agentId: AgentId, computerSessionId: ComputerSessionId, actor: ActorRef): Promise<void>;
  release(agentId: AgentId, computerSessionId: ComputerSessionId, note: string | undefined, actor: ActorRef): Promise<void>;
  saveTemplate(t: Omit<TeamTemplate, 'templateId' | 'version' | 'source'> & { templateId?: TeamTemplateId }, actor: ActorRef): Promise<TeamTemplateId>;
  deleteTemplate(templateId: TeamTemplateId, actor: ActorRef): Promise<void>;
  saveSchedule(s: ScheduleSpec & { scheduleId?: ScheduleId }, actor: ActorRef): Promise<ScheduleId>;
  deleteSchedule(scheduleId: ScheduleId, actor: ActorRef): Promise<void>;
  /** 阶段 8：合并各 TeamSource（04b 第 9.1 节），08 的 team.list 调它。 */
  listTemplates(): Promise<TeamTemplateEntry[]>;
  /** 电脑上用过的工作文件夹：只读、纯推算，读 WorldState.usedWorkspaces；按 lastUsedAt 从新到旧，同值按 path 排（04b 第 14 节）。UsedWorkspace 在 protocol（08 的 workspace.listUsed 回它）。 */
  listUsedWorkspaces(): UsedWorkspace[];
}

export interface CreateRootTaskInput {
  /** 每个根任务开工时指定，界面默认填上一次的（N-14）。 */
  request: string;
  workspace: string;
  /** 模板带流程时开工方式为 workflow，否则 plan_first。 */
  mode: { kind: 'adhoc' } | { kind: 'template'; templateId: TeamTemplateId } | { kind: 'solo'; agentId: AgentId };
  maxParallel?: number;
  /** 不带用设置里的默认预算，'unlimited' 是不设上限的唯一写法（04b 第 14 节）；由 03 写 usage.budget_set。 */
  budget?: BudgetInput | 'unlimited';
  /** 你发起时附的。写入前核对大块内容，不对就整条拒绝（04b 第 2.6 节）。个数和大小的上限归 08。 */
  userAttachments?: UserAttachmentInput[];
}

/** 出错时抛出；08 把 code 映射成接口错误码，按 domain 回 409 并带回 current。 */
export interface OrchestratorError {
  code: 'not_found' | 'precondition_failed' | 'invalid' | 'forbidden';
  message: string;
  problems?: string[];
  /**
 * 08 第 7.4 节的领域错误码；message.question_closed：提问已被回答。
 * default_model_not_set、default_model_unavailable：开工检查默认模型不过（03 第 8.7 节，04b 第 2.3 节），code 为 precondition_failed，
 * 08 回 409；problems 取 ModelSummary.problems。这两个是 08 第 2.3 节的老写法，不带点。
 * attachment.not_found：附件的 blob 不在库里或摘要、大小对不上，整条拒绝（04b 第 2.6 节；阶段 2 起）。
*/
  domain?:
    | 'task.already_exists' | 'plan.not_pending' | 'plan.revision_mismatch' | 'task.invalid_state' | 'message.question_closed'
    | 'computer.already_taken_over' | 'computer.not_taken_over'
    | 'attachment.not_found' | 'default_model_not_set' | 'default_model_unavailable';
  /** 守卫拒绝时带回当前结果（例如已存在的任务、最新的修订号）。 */
  current?: JsonValue;
}

/** 团队模板（04b 第 9.1 节）：team.template_saved 只记 spec，名字、说明、来源不进事件。 */
export interface TeamTemplate extends TeamSpec {
  templateId: TeamTemplateId; name: string; description?: string;
  /** 每保存一次加一。 */
  source: 'preset' | 'custom'; version: number;
}

/** 扩展点“团队来源”（02 第 5.1 节的 team_source）；内置 'preset'、'custom'。 */
export interface TeamSource {
  readonly id: string;
  list(): { templateId: TeamTemplateId; name: string; version: number; hasWorkflow: boolean }[];
  get(templateId: TeamTemplateId): TeamTemplate | null;
}

/** 阶段 8：listTemplates() 的一项；取不到的来源，或没过 04b 第 9.2 节校验的模板，以 unavailable 标出。 */
export type TeamTemplateEntry =
  | { sourceId: string; template: TeamTemplate }
  | { sourceId: string; unavailable: { reason: 'timeout' | 'error' | 'invalid'; message?: string; templateId?: TeamTemplateId } };

/** 扩展点“定时触发”（02 第 5.1 节的 trigger_source）；内置 'time'。 */
export interface TriggerSource {
  readonly kind: string;
  /** 纯函数；时区换算用运行时自带的国际化接口，不判断操作系统。 */
  nextDue(spec: ScheduleSpec, after: EpochMs): EpochMs | null;
}
