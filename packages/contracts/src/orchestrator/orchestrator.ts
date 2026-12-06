// Collaborative organization (A/AC.254/5/Add.1)04b Section 14 Location "Coordination" (Section 4.2, 02 Section 5.1)orchestrator), the first edition is only served by an internal plugin (04 Section 1.4).
// Your operation is called by the 08 route; actor By 08, by the certificate, Agent Can't get it here.
import type {
  ActorRef, AgentId, BudgetInput, AgentRole, AssignmentId, ComputerSessionId, EpochMs, JsonValue, Layer, MessageId, ModelRef, PlanChange, PlanId, ScheduleId,
  ScheduleSpec, Seq, StopTarget, TaskId, TeamSpec, TeamTemplateId, UsedWorkspace, UserAttachmentInput,
} from '@product/protocol';
import type { AgentSpec } from '../runtime/index.js';

export interface Orchestrator {
  /** taskId By client (software, etc.).*/
  createRootTask(input: { taskId: TaskId } & CreateRootTaskInput, actor: ActorRef): Promise<TaskId>;
  revisePlan(planId: PlanId, baseRevision: number, changes: PlanChange[], actor: ActorRef): Promise<number>;
  confirmPlan(planId: PlanId, revision: number, actor: ActorRef): Promise<void>;
  discardPlan(planId: PlanId, actor: ActorRef): Promise<void>;
  /**
 * 08 agent.update (PATCH /agents/{agentId♪ I'm going to work Agent (d) The configuration of the equipment (04 Section 2.2; 04b Section 14)
 * changes Shape Same agent.updated (excluding agentId, origin;from disks saved permissionCeiling More than responsible, press 05 policy.ceiling_applied.
*/
  updateAgent(
    input: { agentId: AgentId; changes: Partial<Omit<AgentSpec, 'agentId' | 'origin'>> },
    actor: ActorRef,
  ): Promise<void>;
  addInstruction(
    input: { agentId: AgentId; text: string; target?: { assignmentId: AssignmentId } | { taskId: TaskId }; urgent?: boolean; userAttachments?: UserAttachmentInput[] },
    actor: ActorRef,
  ): Promise<Seq>;
  /** messageId By client; inReplyTo It's the question that was answered.body It can be empty (04b Section 2.6.*/
  answer(input: { messageId: MessageId; inReplyTo: MessageId; body: string; userAttachments?: UserAttachmentInput[] }, actor: ActorRef): Promise<MessageId>;
  stop(target: StopTarget, actor: ActorRef): Promise<void>;
  /** Guard: The current officer is still in charge.fromAgentId. */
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
  /** actor Or it can be {kind: 'system', module: 'exec': You pause as soon as you move the mouse keyboard.*/
  takeover(agentId: AgentId, computerSessionId: ComputerSessionId, actor: ActorRef): Promise<void>;
  release(agentId: AgentId, computerSessionId: ComputerSessionId, note: string | undefined, actor: ActorRef): Promise<void>;
  saveTemplate(t: Omit<TeamTemplate, 'templateId' | 'version' | 'source'> & { templateId?: TeamTemplateId }, actor: ActorRef): Promise<TeamTemplateId>;
  deleteTemplate(templateId: TeamTemplateId, actor: ActorRef): Promise<void>;
  saveSchedule(s: ScheduleSpec & { scheduleId?: ScheduleId }, actor: ActorRef): Promise<ScheduleId>;
  deleteSchedule(scheduleId: ScheduleId, actor: ActorRef): Promise<void>;
  /** Phase 8: Merge TeamSource (04b Section 9.1, 08 team.list-Turn it.*/
  listTemplates(): Promise<TeamTemplateEntry[]>;
  /** Work folders used on computers: read-only, pure extrapolation, read WorldState.usedWorkspaces;by lastUsedAt New to old, same value by path Line (in %2)04b Section 14)UsedWorkspace Yes.protocol (08)workspace.listUsed Turn it back.*/
  listUsedWorkspaces(): UsedWorkspace[];
}

export interface CreateRootTaskInput {
  /** When each job starts, specify the last one by default (N-14). */
  request: string;
  workspace: string;
  /** Templates with process start with workflow Or else plan_first. */
  mode: { kind: 'adhoc' } | { kind: 'template'; templateId: TeamTemplateId } | { kind: 'solo'; agentId: AgentId };
  maxParallel?: number;
  /** Do not use default budget in settings, 'unlimited' is the only writing without a ceiling (04b Section 14; by 03 usage.budget_set. */
  budget?: BudgetInput | 'unlimited';
  /** You attached it to your start... check the big pieces before writing, and not reject the whole article.04b Section 2.6.. The maximum number and size is 08.*/
  userAttachments?: UserAttachmentInput[];
}

/** Throw out when there is a mistake;08 code Map to interface error code, press domain Back to 409 and bring back current. */
export interface OrchestratorError {
  code: 'not_found' | 'precondition_failed' | 'invalid' | 'forbidden';
  message: string;
  problems?: string[];
  /**
 * 08 The domain error code in Section 7.4; message.question_closed: The question has been answered.
 * default_model_not_set, default_model_unavailable: Start of work to check the default model but no (03 § 8.7, 04b Section 2.3), code Yes precondition_failed,
 * 08 Return 409; problems Remove ModelSummary.problems These are the old versions of Section 2.3, not a bit.
 * attachment.not_found_: Annex blob Not in the library or in the abstract, not in the size of the article, and rejected in the whole article (in the form of a summary).04b I'm sorry 2.6 Section;Phase 2 Rise).
*/
  domain?:
    | 'task.already_exists' | 'plan.not_pending' | 'plan.revision_mismatch' | 'task.invalid_state' | 'message.question_closed'
    | 'computer.already_taken_over' | 'computer.not_taken_over'
    | 'attachment.not_found' | 'default_model_not_set' | 'default_model_unavailable';
  /** Guards take back the results when they refuse (e.g., the existing task, the latest revision).*/
  current?: JsonValue;
}

/** Team Template (04b Section 9.1: team.template_saved Just remember spec Name, description, source is not in the event.*/
export interface TeamTemplate extends TeamSpec {
  templateId: TeamTemplateId; name: string; description?: string;
  /** Every time I save it, I add one.*/
  source: 'preset' | 'custom'; version: number;
}

/** Extension point, Team Source (02 Section 5.1)team_source); built-in 'preset','custom'. */
export interface TeamSource {
  readonly id: string;
  list(): { templateId: TeamTemplateId; name: string; version: number; hasWorkflow: boolean }[];
  get(templateId: TeamTemplateId): TeamTemplate | null;
}

/** Stage 8: listTemplates () One of the sources not available or not available 04b Section 9.2 validated templates to unavailable Mark it.*/
export type TeamTemplateEntry =
  | { sourceId: string; template: TeamTemplate }
  | { sourceId: string; unavailable: { reason: 'timeout' | 'error' | 'invalid'; message?: string; templateId?: TeamTemplateId } };

/** Extension point "time-trigger" (02 Section 5.1)trigger_source); built-in 'time'. */
export interface TriggerSource {
  readonly kind: string;
  /** Pure function; time zone conversion using the international interface that you bring when you run, without judging the operating system.*/
  nextDue(spec: ScheduleSpec, after: EpochMs): EpochMs | null;
}
