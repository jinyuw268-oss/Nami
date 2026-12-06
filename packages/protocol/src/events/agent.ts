// agent、team、memory、schedule、intervention 五个领域的 23 种事件（01 第 3.5 节；完整数据归 04 第 2、4.6、4.7、7、11 节与 04b 第 9、10、12、16 节）。
// 类型照文档逐字段写，校验规则标注成对应的接口；文档有缺口的地方写“暂定：原因，出处”，不自己补设计。
// 04 的 AgentSpec、TeamTemplate 属于 contracts（P1-07）：这里只写事件数据要用的部分；AgentRole、TextField 等和别的领域共用的在 shared.ts。
import { defineEvents } from '../catalog.js';
import { blobRef, modelText, type BlobRef, type EpochMs, type ModelText, type Seq } from '../envelope.js';
import {
  id, type AgentId, type AssignmentId, type ComputerSessionId, type McpServerId, type ModelCallId, type PlanId, type ScheduleId, type TaskId,
  type TeamTemplateId, type ToolCallId, type WaitId,
} from '../ids.js';
import { array, boolean, integer, literal, named, object, oneOf, optional, string, union, type Schema } from '../schema.js';
import { budgetInput, type BudgetInput } from './model.js';
import {
  agentRole, clockTime, computerId, epochMs, expectedOutput, layer, modelRef, nullable, packId, permissionCeiling, seqRef, skillId, stopTarget, subAgentProviderId,
  textField, userAttachment, waitTarget, type AgentRole, type ComputerId, type ExpectedOutput, type Layer, type ModelRef, type PackId, type PermissionCeiling,
  type SkillId, type StopTarget, type SubAgentProviderId, type TextField, type UserAttachment, type WaitTarget,
} from './shared.js';

const nonEmpty = string({ minLength: 1 });
const count = integer({ min: 0 });
const skills = union(literal('all'), array(skillId));

// ---- agent ----

/** agent.created 的数据就是一份 AgentSpec（04 第 2.1 节）。 */
export interface AgentCreatedData {
  agentId: AgentId;
  name: TextField;
  role: AgentRole;
  /** null：跟随默认模型，实际用的模型看 assignment.created.modelRef。 */
  modelRef: ModelRef | null;
  reasoningEffort?: string;
  avatarRef: PackId;
  avatarPinned: boolean;
  /** default：默认 Agent；内置主管仍是唯一的 builtin。 */
  origin: 'builtin' | 'default' | 'preset' | 'adhoc' | 'custom';
  template?: { templateId: TeamTemplateId; slotId: string };
  fromPlan?: { planId: PlanId; slotKey: string };
  computer?: ComputerId;
  layers: Layer[];
  skills: 'all' | SkillId[];
  mcpServers: McpServerId[];
  providerId: SubAgentProviderId;
  parentAgentId?: AgentId;
  permissionCeiling: PermissionCeiling;
}
export const agentCreatedData: Schema<AgentCreatedData> = named('AgentCreatedData', object({
  agentId: id('agt'), name: textField, role: agentRole, modelRef: nullable(modelRef), reasoningEffort: optional(nonEmpty), avatarRef: packId, avatarPinned: boolean(),
  origin: oneOf(['builtin', 'default', 'preset', 'adhoc', 'custom']),
  template: optional(object({ templateId: id('tmp'), slotId: nonEmpty })), fromPlan: optional(object({ planId: id('pln'), slotKey: nonEmpty })),
  computer: optional(computerId), layers: array(layer), skills, mcpServers: array(id('mcp')), providerId: subAgentProviderId, parentAgentId: optional(id('agt')),
  permissionCeiling,
}));

/** agent.updated：{ agentId, changes: Partial<AgentSpec 除 agentId、origin 外的字段> }（04 第 2.1 节）。 */
export interface AgentUpdatedData { agentId: AgentId; changes: Partial<Omit<AgentCreatedData, 'agentId' | 'origin'>> }
export const agentUpdatedData: Schema<AgentUpdatedData> = named('AgentUpdatedData', object({
  agentId: id('agt'),
  changes: object({
    name: optional(textField), role: optional(agentRole), modelRef: optional(nullable(modelRef)), reasoningEffort: optional(nonEmpty), avatarRef: optional(packId),
    avatarPinned: optional(boolean()), template: optional(object({ templateId: id('tmp'), slotId: nonEmpty })),
    fromPlan: optional(object({ planId: id('pln'), slotKey: nonEmpty })), computer: optional(computerId), layers: optional(array(layer)), skills: optional(skills),
    mcpServers: optional(array(id('mcp'))), providerId: optional(subAgentProviderId), parentAgentId: optional(id('agt')), permissionCeiling: optional(permissionCeiling),
  }),
}));

export interface AgentArchivedData { agentId: AgentId }
export const agentArchivedData: Schema<AgentArchivedData> = named('AgentArchivedData', object({ agentId: id('agt') }));

export interface AgentWaitingStartedData { agentId: AgentId; waitId: WaitId; on: WaitTarget }
export const agentWaitingStartedData: Schema<AgentWaitingStartedData> = named('AgentWaitingStartedData', object({
  agentId: id('agt'), waitId: id('wai'), on: waitTarget,
}));

/** 等待怎么结束的（04 第 3.5 节的唤醒表）：closed 是等待随委派一起结束，不占席位（04 第 2.5 节）。 */
export const WAIT_OUTCOMES = ['satisfied', 'instruction', 'woken', 'closed', 'cancelled', 'timeout', 'interrupted'] as const;
export type WaitOutcome = (typeof WAIT_OUTCOMES)[number];
export const waitOutcome: Schema<WaitOutcome> = named('WaitOutcome', oneOf(WAIT_OUTCOMES));
export interface AgentWaitingEndedData { agentId: AgentId; waitId: WaitId; outcome: WaitOutcome }
export const agentWaitingEndedData: Schema<AgentWaitingEndedData> = named('AgentWaitingEndedData', object({
  agentId: id('agt'), waitId: id('wai'), outcome: waitOutcome,
}));

/** 模型声称的任务状态（04b 第 2.5 节）。 */
export interface StatusClaim { taskId: TaskId; status: 'completed' | 'in_progress' | 'failed' | 'blocked' }
export const statusClaim: Schema<StatusClaim> = named('StatusClaim', object({
  taskId: id('tsk'), status: oneOf(['completed', 'in_progress', 'failed', 'blocked']),
}));
/** 来源性质 model：只作“自述”标注，不改任何状态（01 第 2.2 节）。 */
export interface AgentStatusClaimedData { agentId: AgentId; claims: StatusClaim[]; text: ModelText }
export const agentStatusClaimedData: Schema<AgentStatusClaimedData> = named('AgentStatusClaimedData', object({
  agentId: id('agt'), claims: array(statusClaim), text: modelText,
}));

/** 04 第 4.6 节压缩。summary 是模型写的摘要（大块内容，界面标“模型摘要（未核实）”），digest 是系统生成的事实清单。
 *  暂定：summary 按派工说明写成 BlobRef 而不是 ModelText（04 第 11 节“大块内容，模型文字”）；replacedSteps 的步序号起点没写，按不小于 0。 */
export interface AgentContextCompactedData {
  method: 'summary' | 'truncate'; summaryCallId?: ModelCallId; replacedSteps: { from: number; to: number };
  tokensBefore: number; tokensAfter: number; summary?: BlobRef; digest: BlobRef;
}
export const agentContextCompactedData: Schema<AgentContextCompactedData> = named('AgentContextCompactedData', object({
  method: oneOf(['summary', 'truncate']), summaryCallId: optional(id('mdl')), replacedSteps: object({ from: count, to: count }),
  tokensBefore: count, tokensAfter: count, summary: optional(blobRef), digest: blobRef,
}));

/** 打转规则（04 第 4.7 节 LoopRule）。 */
export const LOOP_RULES = ['repeat', 'failing', 'text_only'] as const;
export type LoopRule = (typeof LOOP_RULES)[number];
export const loopRule: Schema<LoopRule> = named('LoopRule', oneOf(LOOP_RULES));
/** 暂定：text_only 没有工具调用，toolCallIds 允许为空；count 按不小于 1（04 第 4.7 节阈值最低 2）。 */
export interface AgentLoopDetectedData { level: 'warning' | 'stuck'; rule: LoopRule; count: number; toolCallIds: ToolCallId[] }
export const agentLoopDetectedData: Schema<AgentLoopDetectedData> = named('AgentLoopDetectedData', object({
  level: oneOf(['warning', 'stuck']), rule: loopRule, count: integer({ min: 1 }), toolCallIds: array(id('tcl')),
}));

// ---- team（04b 第 9 节）----

/** 团队模板里的一个岗位（04b 第 9.1 节 RoleSlot）：只有白名单里的字段，多出来的字段算错（第 9.2 节）。 */
export interface RoleSlot {
  slotId: string; name: string; role: AgentRole; modelRef?: ModelRef; avatarRef?: PackId; layers: Layer[];
  skills: 'all' | SkillId[]; mcpServers: McpServerId[]; memorySeed?: string; bindAgentId?: AgentId;
}
export const roleSlot: Schema<RoleSlot> = named('RoleSlot', object({
  slotId: nonEmpty, name: string(), role: agentRole, modelRef: optional(modelRef), avatarRef: optional(packId), layers: array(layer), skills,
  mcpServers: array(id('mcp')), memorySeed: optional(string()), bindAgentId: optional(id('agt')),
}));

/** 流程的一步（04b 第 9.1 节 WorkflowStep）。
 *  暂定：origin 在 04b 里写“默认 new”，类型却是必填，照类型写成必填。 */
export interface WorkflowStep {
  stepId: string; title: string; brief: string; slotId: string; layers: Layer[]; dependsOn: string[];
  expectedOutputs: ExpectedOutput[];
}
export const workflowStep: Schema<WorkflowStep> = named('WorkflowStep', object({
  stepId: nonEmpty, title: string(), brief: string(), slotId: nonEmpty, layers: array(layer), dependsOn: array(nonEmpty),
  expectedOutputs: array(expectedOutput),
}));

export interface TeamSpec { lead: RoleSlot; members: RoleSlot[]; workflow?: WorkflowStep[] }
export const teamSpec: Schema<TeamSpec> = named('TeamSpec', object({ lead: roleSlot, members: array(roleSlot), workflow: optional(array(workflowStep)) }));

/** 暂定：04b 第 9.3 节写 { templateId, spec, version }，spec 是 TeamSpec，模板的名字、说明、来源不在事件里；version 每保存一次加一，起点按 1。 */
export interface TeamTemplateSavedData { templateId: TeamTemplateId; spec: TeamSpec; version: number }
export const teamTemplateSavedData: Schema<TeamTemplateSavedData> = named('TeamTemplateSavedData', object({
  templateId: id('tmp'), spec: teamSpec, version: integer({ min: 1 }),
}));
export interface TeamTemplateDeletedData { templateId: TeamTemplateId }
export const teamTemplateDeletedData: Schema<TeamTemplateDeletedData> = named('TeamTemplateDeletedData', object({ templateId: id('tmp') }));

// ---- memory（04 第 7 节）----

/** 记忆改动的种类（04 第 7 节 MemoryChange['op']）：事件里只有种类，改动的文字在大块内容里。 */
export const MEMORY_OPS = ['append', 'replace', 'rewrite'] as const;
export type MemoryOp = (typeof MEMORY_OPS)[number];
export const memoryOp: Schema<MemoryOp> = named('MemoryOp', oneOf(MEMORY_OPS));
/** 谁改的（04 第 7 节 MemoryAuthor['kind']，04 第 11 节加了 template）。 */
export const MEMORY_AUTHOR_KINDS = ['agent', 'user', 'template'] as const;
export type MemoryAuthorKind = (typeof MEMORY_AUTHOR_KINDS)[number];
export const memoryAuthorKind: Schema<MemoryAuthorKind> = named('MemoryAuthorKind', oneOf(MEMORY_AUTHOR_KINDS));

/** content 是改动后整份记忆（大块内容，Agent 写的部分界面标模型文字）。暂定：MemoryAuthor.template 带的 templateId 01 的字段表里没有，事件数据不带；
 *  by 取 MemoryAuthor 的种类（04 第 7 节 history 的 by 就是 MemoryAuthor['kind']），toolCallId 单列（by 为 agent 时）。 */
export interface MemoryUpdatedData { agentId: AgentId; content: BlobRef; by: MemoryAuthorKind; op: MemoryOp; size: number; toolCallId?: ToolCallId }
export const memoryUpdatedData: Schema<MemoryUpdatedData> = named('MemoryUpdatedData', object({
  agentId: id('agt'), content: blobRef, by: memoryAuthorKind, op: memoryOp, size: count, toolCallId: optional(id('tcl')),
}));
/** 暂定：01 第 3.5 节只写“撤销时带 toSeq”，字段取 memory.updated 的一部分（只有你能撤销，by 固定 user，没有 op、toolCallId）；content 是恢复后的整份记忆。 */
export interface MemoryRevertedData { agentId: AgentId; content: BlobRef; by: 'user'; size: number; toSeq: Seq }
export const memoryRevertedData: Schema<MemoryRevertedData> = named('MemoryRevertedData', object({
  agentId: id('agt'), content: blobRef, by: literal('user'), size: count, toSeq: seqRef,
}));

// ---- schedule（04b 第 12 节）----

/** 定时的设定（04b 第 12 节 ScheduleSpec）。暂定：timeZone 只查非空（IANA 名的合法性由生产者用运行时的国际化接口判）；weekdays 的长度、
 *  budget 的形状同 03 的 BudgetInput。 */
export interface ScheduleSpec {
  name: string; request: string; templateId: TeamTemplateId; workspace: string;
  rule:
    | { kind: 'daily'; at: string }
    | { kind: 'weekly'; at: string; weekdays: number[] }
    | { kind: 'every'; minutes: number }
    | { kind: 'once'; at: EpochMs };
  timeZone: string; missed: 'skip' | 'run_once'; budget?: BudgetInput | 'unlimited'; enabled: boolean;   // 与 CreateRootTaskInput.budget 同形；'unlimited'：不设上限（04b 第 12 节）
}
export const scheduleSpec: Schema<ScheduleSpec> = named('ScheduleSpec', object({
  name: string(), request: string(), templateId: id('tmp'), workspace: nonEmpty,
  rule: union(
    object({ kind: literal('daily'), at: clockTime }),
    object({ kind: literal('weekly'), at: clockTime, weekdays: array(integer({ min: 1, max: 7 })) }),
    object({ kind: literal('every'), minutes: integer({ min: 15 }) }),
    object({ kind: literal('once'), at: epochMs }),
  ),
  timeZone: nonEmpty, missed: oneOf(['skip', 'run_once']), budget: optional(union(budgetInput, literal('unlimited'))), enabled: boolean(),
}));

export interface ScheduleSavedData { scheduleId: ScheduleId; spec: ScheduleSpec; templateId: TeamTemplateId }
export const scheduleSavedData: Schema<ScheduleSavedData> = named('ScheduleSavedData', object({
  scheduleId: id('sch'), spec: scheduleSpec, templateId: id('tmp'),
}));
/** 暂定：04b 第 16 节只给了 schedule.saved 的数据，删除只带 scheduleId（推算“整项删掉”只要它）。 */
export interface ScheduleDeletedData { scheduleId: ScheduleId }
export const scheduleDeletedData: Schema<ScheduleDeletedData> = named('ScheduleDeletedData', object({ scheduleId: id('sch') }));
export interface ScheduleFiredData { scheduleId: ScheduleId; rootTaskId: TaskId; dueAt: EpochMs; late: boolean }
export const scheduleFiredData: Schema<ScheduleFiredData> = named('ScheduleFiredData', object({
  scheduleId: id('sch'), rootTaskId: id('tsk'), dueAt: epochMs, late: boolean(),
}));
/** 暂定：count 按不小于 1（错过至少一次才写）。 */
export interface ScheduleMissedData {
  scheduleId: ScheduleId; dueAt: EpochMs; handling: 'skipped' | 'run_now' | 'skipped_overlap' | 'failed'; count: number; reason?: string;
}
export const scheduleMissedData: Schema<ScheduleMissedData> = named('ScheduleMissedData', object({
  scheduleId: id('sch'), dueAt: epochMs, handling: oneOf(['skipped', 'run_now', 'skipped_overlap', 'failed']), count: integer({ min: 1 }), reason: optional(string()),
}));

// ---- intervention（04b 第 10 节）----

/** 你给某个 Agent 补充指示：text 是你写的，不是模型文字；带附件时可以是空的（04b 第 2.6 节）。 */
export interface InterventionInstructionAddedData {
  agentId: AgentId; text: string; target: { assignmentId: AssignmentId } | { taskId: TaskId }; urgent: boolean;
  userAttachments?: UserAttachment[];  // 你追加指示时附的（04b 第 2.6 节）；阶段 2
}
export const interventionInstructionAddedData: Schema<InterventionInstructionAddedData> = named('InterventionInstructionAddedData', object({
  agentId: id('agt'), text: string(), target: union(object({ assignmentId: id('asg') }), object({ taskId: id('tsk') })), urgent: boolean(),
  userAttachments: optional(array(userAttachment)),
}));
export interface InterventionStopRequestedData { target: StopTarget }
export const interventionStopRequestedData: Schema<InterventionStopRequestedData> = named('InterventionStopRequestedData', object({ target: stopTarget }));
export interface InterventionReassignedData { taskId: TaskId; fromAgentId: AgentId; toAgentId: AgentId; carryOver: 'evidence' | 'none'; newAgent: boolean }
export const interventionReassignedData: Schema<InterventionReassignedData> = named('InterventionReassignedData', object({
  taskId: id('tsk'), fromAgentId: id('agt'), toAgentId: id('agt'), carryOver: oneOf(['evidence', 'none']), newAgent: boolean(),
}));
export interface InterventionRetryRequestedData { taskId: TaskId; agentId: AgentId; modelRef?: ModelRef }
export const interventionRetryRequestedData: Schema<InterventionRetryRequestedData> = named('InterventionRetryRequestedData', object({
  taskId: id('tsk'), agentId: id('agt'), modelRef: optional(modelRef),
}));
export interface InterventionResumeRequestedData { rootTaskId: TaskId }
export const interventionResumeRequestedData: Schema<InterventionResumeRequestedData> = named('InterventionResumeRequestedData', object({ rootTaskId: id('tsk') }));
export interface InterventionTakeoverStartedData { agentId: AgentId; computerSessionId: ComputerSessionId; assignmentId?: AssignmentId }
export const interventionTakeoverStartedData: Schema<InterventionTakeoverStartedData> = named('InterventionTakeoverStartedData', object({
  agentId: id('agt'), computerSessionId: id('cps'), assignmentId: optional(id('asg')),
}));
export interface InterventionTakeoverReleasedData {
  agentId: AgentId; computerSessionId: ComputerSessionId; by: 'user' | 'service_restart'; note?: string; durationMs: number;
}
export const interventionTakeoverReleasedData: Schema<InterventionTakeoverReleasedData> = named('InterventionTakeoverReleasedData', object({
  agentId: id('agt'), computerSessionId: id('cps'), by: oneOf(['user', 'service_restart']), note: optional(string()), durationMs: count,
}));

// ---- 目录 ----

export interface AgentEventData {
  'agent.created': AgentCreatedData;
  'agent.updated': AgentUpdatedData;
  'agent.archived': AgentArchivedData;
  'agent.waiting_started': AgentWaitingStartedData;
  'agent.waiting_ended': AgentWaitingEndedData;
  'agent.status_claimed': AgentStatusClaimedData;
  'agent.context_compacted': AgentContextCompactedData;
  'agent.loop_detected': AgentLoopDetectedData;
  'team.template_saved': TeamTemplateSavedData;
  'team.template_deleted': TeamTemplateDeletedData;
  'memory.updated': MemoryUpdatedData;
  'memory.reverted': MemoryRevertedData;
  'schedule.saved': ScheduleSavedData;
  'schedule.deleted': ScheduleDeletedData;
  'schedule.fired': ScheduleFiredData;
  'schedule.missed': ScheduleMissedData;
  'intervention.instruction_added': InterventionInstructionAddedData;
  'intervention.stop_requested': InterventionStopRequestedData;
  'intervention.reassigned': InterventionReassignedData;
  'intervention.retry_requested': InterventionRetryRequestedData;
  'intervention.resume_requested': InterventionResumeRequestedData;
  'intervention.takeover_started': InterventionTakeoverStartedData;
  'intervention.takeover_released': InterventionTakeoverReleasedData;
}

// 暂定（整个文件）：corr 全写 optional（文档只给了模型调用、工具调用、方案、交接的关联号，这五个领域没写）；
// scope：只有 agent.context_compacted、agent.loop_detected 有文档依据（01 第 3.5 节末段、04 第 11 节），其余写 []（标识都在数据里；
// agent.waiting_* 的委派号推算要用，但文档没说放 scope 还是 data，等 04b 补）；blobs：数据里有 BlobRef、ModelText（可带 fullRef）的写 optional 或 required。
export const AGENT_EVENTS = defineEvents<AgentEventData>({
  'agent.created': { owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: agentCreatedData, blobs: 'optional' },
  'agent.updated': { owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: agentUpdatedData, blobs: 'optional' },
  'agent.archived': { owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: agentArchivedData, blobs: 'none' },
  'agent.waiting_started': { owner: '04', producers: ['runtime', 'orchestrator'], scope: [], corr: 'optional', payload: agentWaitingStartedData, blobs: 'none' },
  'agent.waiting_ended': { owner: '04', producers: ['runtime', 'orchestrator'], scope: [], corr: 'optional', payload: agentWaitingEndedData, blobs: 'none' },
  'agent.status_claimed': {
    owner: '04', producers: ['runtime'], provenance: ['model'], scope: [], corr: 'optional', payload: agentStatusClaimedData, blobs: 'optional',
  },
  'agent.context_compacted': {
    owner: '04', producers: ['runtime'], scope: ['agentId', 'assignmentId'], corr: 'optional', payload: agentContextCompactedData, blobs: 'required',
  },
  'agent.loop_detected': {
    owner: '04', producers: ['runtime'], scope: ['agentId', 'assignmentId'], corr: 'optional', payload: agentLoopDetectedData, blobs: 'none',
  },
  'team.template_saved': { owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: teamTemplateSavedData, blobs: 'optional' },
  'team.template_deleted': { owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: teamTemplateDeletedData, blobs: 'none' },
  'memory.updated': { owner: '04', producers: ['runtime'], scope: [], corr: 'optional', payload: memoryUpdatedData, blobs: 'required' },
  'memory.reverted': { owner: '04', producers: ['runtime'], scope: [], corr: 'optional', payload: memoryRevertedData, blobs: 'required' },
  'schedule.saved': { owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: scheduleSavedData, blobs: 'none' },
  'schedule.deleted': { owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: scheduleDeletedData, blobs: 'none' },
  'schedule.fired': { owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: scheduleFiredData, blobs: 'none' },
  'schedule.missed': { owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: scheduleMissedData, blobs: 'none' },
  'intervention.instruction_added': {
    owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: interventionInstructionAddedData, blobs: 'optional',
  },
  'intervention.stop_requested': { owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: interventionStopRequestedData, blobs: 'none' },
  'intervention.reassigned': { owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: interventionReassignedData, blobs: 'none' },
  'intervention.retry_requested': {
    owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: interventionRetryRequestedData, blobs: 'none',
  },
  'intervention.resume_requested': {
    owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: interventionResumeRequestedData, blobs: 'none',
  },
  'intervention.takeover_started': {
    owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: interventionTakeoverStartedData, blobs: 'none',
  },
  'intervention.takeover_released': {
    owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: interventionTakeoverReleasedData, blobs: 'none',
  },
});
