// agent, team, memory, schedule, intervention 23 incidents in five areas (01 Section 3.5; complete data in 04 Sections 2, 4.6, 4.7, 7, 11 04b Sections 9, 10, 12, 16)
// Type written by field of document, verification rules marked as corresponding interface; document blank "Provisional: Reason, Origin" not self-designed.
// 04 AgentSpec, TeamTemplate belong to contracts (P1-07: This is only about the part of the event data that is to be used; AgentRole, TextField And what's in the other field.shared.ts.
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

/** agent.created The data is one.AgentSpec (04 Section 2.1 )*/
export interface AgentCreatedData {
  agentId: AgentId;
  name: TextField;
  role: AgentRole;
  /** null: Follow the default model, look at the actual model assignment.created.modelRef. */
  modelRef: ModelRef | null;
  reasoningEffort?: string;
  avatarRef: PackId;
  avatarPinned: boolean;
  /** default: Default Agent; the internal supervisor is still the only one builtin. */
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

/** agent.updated:{ agentId, changes: Partial<AgentSpec Divide agentId, origin Outside field } (04 Section 2.1).*/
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

/** Waiting for how to end (04 Awakening Table of Section 3.5): closed Waiting for the end of the assignment without a seat (04 Section 2.5).*/
export const WAIT_OUTCOMES = ['satisfied', 'instruction', 'woken', 'closed', 'cancelled', 'timeout', 'interrupted'] as const;
export type WaitOutcome = (typeof WAIT_OUTCOMES)[number];
export const waitOutcome: Schema<WaitOutcome> = named('WaitOutcome', oneOf(WAIT_OUTCOMES));
export interface AgentWaitingEndedData { agentId: AgentId; waitId: WaitId; outcome: WaitOutcome }
export const agentWaitingEndedData: Schema<AgentWaitingEndedData> = named('AgentWaitingEndedData', object({
  agentId: id('agt'), waitId: id('wai'), outcome: waitOutcome,
}));

/** The task state claimed by the model (04b Section 2.5)*/
export interface StatusClaim { taskId: TaskId; status: 'completed' | 'in_progress' | 'failed' | 'blocked' }
export const statusClaim: Schema<StatusClaim> = named('StatusClaim', object({
  taskId: id('tsk'), status: oneOf(['completed', 'in_progress', 'failed', 'blocked']),
}));
/** Nature of source model: Mark "self-narrative" only, without any change in status (01 Section 2.2).*/
export interface AgentStatusClaimedData { agentId: AgentId; claims: StatusClaim[]; text: ModelText }
export const agentStatusClaimedData: Schema<AgentStatusClaimedData> = named('AgentStatusClaimedData', object({
  agentId: id('agt'), claims: array(statusClaim), text: modelText,
}));

/** 04 Section 4.6 Condensed.summary It's a summary of the model (large pieces, interface label "model summary (unverified)), digest It's a list of facts generated by the system.
 * Provisional: summary By job assignment note BlobRef Not ModelText (04 Section 11, "Big Thread, Model Text"); replacedSteps The step number does not start, press not less than.*/
export interface AgentContextCompactedData {
  method: 'summary' | 'truncate'; summaryCallId?: ModelCallId; replacedSteps: { from: number; to: number };
  tokensBefore: number; tokensAfter: number; summary?: BlobRef; digest: BlobRef;
}
export const agentContextCompactedData: Schema<AgentContextCompactedData> = named('AgentContextCompactedData', object({
  method: oneOf(['summary', 'truncate']), summaryCallId: optional(id('mdl')), replacedSteps: object({ from: count, to: count }),
  tokensBefore: count, tokensAfter: count, summary: optional(blobRef), digest: blobRef,
}));

/** Twisting rules (04 Section 4.7)LoopRule). */
export const LOOP_RULES = ['repeat', 'failing', 'text_only'] as const;
export type LoopRule = (typeof LOOP_RULES)[number];
export const loopRule: Schema<LoopRule> = named('LoopRule', oneOf(LOOP_RULES));
/** Provisional: text_only There are no tools to call.toolCallIds Allow to be empty; count Press not less than 1 (04 Section 4.7 threshold 2 ).*/
export interface AgentLoopDetectedData { level: 'warning' | 'stuck'; rule: LoopRule; count: number; toolCallIds: ToolCallId[] }
export const agentLoopDetectedData: Schema<AgentLoopDetectedData> = named('AgentLoopDetectedData', object({
  level: oneOf(['warning', 'stuck']), rule: loopRule, count: integer({ min: 1 }), toolCallIds: array(id('tcl')),
}));

// ---- team (04b Section 9 -

/** A position in the team template (04b Section 9.1 RoleSlot: Only white list fields, the extra fields are miscalculated (Section 9.2).*/
export interface RoleSlot {
  slotId: string; name: string; role: AgentRole; modelRef?: ModelRef; avatarRef?: PackId; layers: Layer[];
  skills: 'all' | SkillId[]; mcpServers: McpServerId[]; memorySeed?: string; bindAgentId?: AgentId;
}
export const roleSlot: Schema<RoleSlot> = named('RoleSlot', object({
  slotId: nonEmpty, name: string(), role: agentRole, modelRef: optional(modelRef), avatarRef: optional(packId), layers: array(layer), skills,
  mcpServers: array(id('mcp')), memorySeed: optional(string()), bindAgentId: optional(id('agt')),
}));

/** Step of the process (04b Section 9.1 WorkflowStep).
 * Provisional: origin Yes.04b"Default" in it.new" the type is filled, written in by type...*/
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

/** Provisional: 04b Section 9.3 {templateId, spec, version }, spec Yes.TeamSpec, the name of the template, the description, the source is not in the event; version Each time you save and one, start with 1.*/
export interface TeamTemplateSavedData { templateId: TeamTemplateId; spec: TeamSpec; version: number }
export const teamTemplateSavedData: Schema<TeamTemplateSavedData> = named('TeamTemplateSavedData', object({
  templateId: id('tmp'), spec: teamSpec, version: integer({ min: 1 }),
}));
export interface TeamTemplateDeletedData { templateId: TeamTemplateId }
export const teamTemplateDeletedData: Schema<TeamTemplateDeletedData> = named('TeamTemplateDeletedData', object({ templateId: id('tmp') }));

// ---- memory (04 Section 7) -

/** Type of memory change (04 § 7)MemoryChange['op']]: There are only types of events, and the text is changed in large sections.*/
export const MEMORY_OPS = ['append', 'replace', 'rewrite'] as const;
export type MemoryOp = (typeof MEMORY_OPS)[number];
export const memoryOp: Schema<MemoryOp> = named('MemoryOp', oneOf(MEMORY_OPS));
/** Who changed it (04 §7 )MemoryAuthor['kind'04, 11 added.template). */
export const MEMORY_AUTHOR_KINDS = ['agent', 'user', 'template'] as const;
export type MemoryAuthorKind = (typeof MEMORY_AUTHOR_KINDS)[number];
export const memoryAuthorKind: Schema<MemoryAuthorKind> = named('MemoryAuthorKind', oneOf(MEMORY_AUTHOR_KINDS));

/** content The first one is a whole memory that has been changed (large pieces of content).Agent Partly interface-based model text).MemoryAuthor.template I brought it.templateId Not available in field tables for 01, event data not available;
 *  by Remove MemoryAuthor Type of the project (04 Section 7 history It's...by Yeah.MemoryAuthor['kind']), toolCallId Single Columns (by Yes agent♪ Time ♪*/
export interface MemoryUpdatedData { agentId: AgentId; content: BlobRef; by: MemoryAuthorKind; op: MemoryOp; size: number; toolCallId?: ToolCallId }
export const memoryUpdatedData: Schema<MemoryUpdatedData> = named('MemoryUpdatedData', object({
  agentId: id('agt'), content: blobRef, by: memoryAuthorKind, op: memoryOp, size: count, toolCallId: optional(id('tcl')),
}));
/** tentatively: 01 Section 3.5 reads "Withdrawal time zone" only toSeq", fields to be taken memory.updated The only thing that can be removed is the part that is not the only thing that can be removed.by Fixed user No, I don't.op, toolCallId); content It's the whole memory after recovery.*/
export interface MemoryRevertedData { agentId: AgentId; content: BlobRef; by: 'user'; size: number; toSeq: Seq }
export const memoryRevertedData: Schema<MemoryRevertedData> = named('MemoryRevertedData', object({
  agentId: id('agt'), content: blobRef, by: literal('user'), size: count, toSeq: seqRef,
}));

// ---- schedule (04b Section 12) -

/** Time-setting (04b Section 12 ScheduleSpec (b) Provisional: timeZone Only non-empty (%2)IANA The legitimacy of the name is determined by the producer using the international interface at the time of operation; weekdays the length of,
 *  budget The shape of 03 BudgetInput. */
export interface ScheduleSpec {
  name: string; request: string; templateId: TeamTemplateId; workspace: string;
  rule:
    | { kind: 'daily'; at: string }
    | { kind: 'weekly'; at: string; weekdays: number[] }
    | { kind: 'every'; minutes: number }
    | { kind: 'once'; at: EpochMs };
  timeZone: string; missed: 'skip' | 'run_once'; budget?: BudgetInput | 'unlimited'; enabled: boolean;   // and CreateRootTaskInput.budget- The homogeneity; unlimited': no ceiling (04b Section 12)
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
/** Provisional: 04b Section 16 is only given.schedule.saved, remove only the tape scheduleId (Debits "completely deleted" as long as it's available)*/
export interface ScheduleDeletedData { scheduleId: ScheduleId }
export const scheduleDeletedData: Schema<ScheduleDeletedData> = named('ScheduleDeletedData', object({ scheduleId: id('sch') }));
export interface ScheduleFiredData { scheduleId: ScheduleId; rootTaskId: TaskId; dueAt: EpochMs; late: boolean }
export const scheduleFiredData: Schema<ScheduleFiredData> = named('ScheduleFiredData', object({
  scheduleId: id('sch'), rootTaskId: id('tsk'), dueAt: epochMs, late: boolean(),
}));
/** Provisional: count Press not less than one (missing at least one time).*/
export interface ScheduleMissedData {
  scheduleId: ScheduleId; dueAt: EpochMs; handling: 'skipped' | 'run_now' | 'skipped_overlap' | 'failed'; count: number; reason?: string;
}
export const scheduleMissedData: Schema<ScheduleMissedData> = named('ScheduleMissedData', object({
  scheduleId: id('sch'), dueAt: epochMs, handling: oneOf(['skipped', 'run_now', 'skipped_overlap', 'failed']), count: integer({ min: 1 }), reason: optional(string()),
}));

// ---- intervention (04b Section 10) -

/** You give it to someone.Agent Additional instructions: text You wrote it, not the model text; it can be empty when you bring an attachment.04b Section 2.6.*/
export interface InterventionInstructionAddedData {
  agentId: AgentId; text: string; target: { assignmentId: AssignmentId } | { taskId: TaskId }; urgent: boolean;
  userAttachments?: UserAttachment[];  // I'm sorry, but I'm sorry.04b Section 2.6; Phase 2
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

// Contents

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

// Provisional (full document): corr All optional (Documents only call models, tools call, programs, interfaces, the five fields are not written);
// scope: Only agent.context_compacted, agent.loop_detected Documentary basis (01, end of section 3.5, 04, 11), remaining writing[] (identify is in the data);
// agent.waiting_:: The assignment number is extrapolated, but the document is not released scope Or is it?data Wait.04b (a) Supplementary; blobs: In the data BlobRef, ModelText (may be carried)fullRef)optional or required.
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
