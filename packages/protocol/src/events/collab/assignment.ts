// assignment Area (01 Section 3.4; data exposure)04b Sections 2.3, 6.3, 8, 16. The full status of the assignment is inferred from these events (Sections 2.3, 6.3, 8, 16).04b Section 3.3;
// No Variable I-07 Shit.assignment.created It's...purpose, reason, trigger, I-25 Shit.assignment.reported.evidence Yes, I can.buildEvidence Recost.
import { defineEvents } from '../../catalog.js';
import { modelText, type EpochMs, type ModelText, type Seq } from '../../envelope.js';
import { id, type AgentId, type ApprovalId, type ArtifactId, type AssignmentId, type MessageId, type ModelCallId, type TaskId, type ToolCallId } from '../../ids.js';
import { array, named, object, oneOf, optional, record, string, type Schema } from '../../schema.js';
import { epochMs, layer, modelRef, seqRef, sha256Hex, subAgentProviderId, type FileEffect, type Layer, type ModelRef } from '../shared.js';
import { count, nonEmpty, positive, principal, type Principal } from './common.js';

export type AssignmentPurpose = 'plan' | 'work' | 'consult';
export const assignmentPurpose: Schema<AssignmentPurpose> = named('AssignmentPurpose', oneOf(['plan', 'work', 'consult']));

export interface AssignmentCreatedData {
  assignmentId: AssignmentId; taskId: TaskId; assigneeAgentId: AgentId;
  requester: Principal;                // And who did it go back to?
  purpose: AssignmentPurpose;
  attempt: number;                     // work: the first assignment to work from 1; plan, consult With 1
  provider: string;                    // SubAgentProviderId
  reason: 'initial' | 'reassigned' | 'retry' | 'reopened' | 'consult';
  inheritsFrom?: AssignmentId;         // Reassignment, retry, return to the last one.
  trigger?: Seq;                       // reason No, it's not.initial, it delivers the reassignment, retests or returns the incident (04b Section 5.3)
  carryOver?: 'evidence' | 'none';     // Your choice when you're reassigned.
  consultFor?: MessageId;              // Answering the question of the assignment.
  modelRef: ModelRef;                  // Model for starting work (scanning)
  layers: Layer[];                     // This time, the floors are ready.
}
export const assignmentCreatedData: Schema<AssignmentCreatedData> = named('AssignmentCreatedData', object({
  assignmentId: id('asg'), taskId: id('tsk'), assigneeAgentId: id('agt'), requester: principal, purpose: assignmentPurpose, attempt: positive,
  provider: subAgentProviderId, reason: oneOf(['initial', 'reassigned', 'retry', 'reopened', 'consult']), inheritsFrom: optional(id('asg')),
  trigger: optional(seqRef), carryOver: optional(oneOf(['evidence', 'none'])), consultFor: optional(id('msg')), modelRef, layers: array(layer),
}));

/** Reasons for failure in accreditation (%1)04b Section 2.3: message It's a word written by the system.detail Yes.fail The reason for the modeling in the tool.*/
export interface AssignmentError {
  kind: 'model' | 'gave_up' | 'no_completion' | 'verification' | 'step_limit' | 'stuck' | 'context_overflow' | 'provider' | 'internal';
  message: string;
  modelCallId?: ModelCallId;
  detail?: ModelText;
}
export const assignmentError: Schema<AssignmentError> = named('AssignmentError', object({
  kind: oneOf(['model', 'gave_up', 'no_completion', 'verification', 'step_limit', 'stuck', 'context_overflow', 'provider', 'internal']),
  message: nonEmpty, modelCallId: optional(id('mdl')), detail: optional(modelText),
}));

export interface AssignmentStartedData { assignmentId: AssignmentId }
export const assignmentStartedData: Schema<AssignmentStartedData> = named('AssignmentStartedData', object({ assignmentId: id('asg') }));

export interface AssignmentCompletedData { assignmentId: AssignmentId; artifacts: ArtifactId[]; via: 'complete' | 'deliver' | 'plan_confirmed' | 'reply' }
export const assignmentCompletedData: Schema<AssignmentCompletedData> = named('AssignmentCompletedData', object({
  assignmentId: id('asg'), artifacts: array(id('art')), via: oneOf(['complete', 'deliver', 'plan_confirmed', 'reply']),
}));

export interface AssignmentFailedData { assignmentId: AssignmentId; error: AssignmentError }
export const assignmentFailedData: Schema<AssignmentFailedData> = named('AssignmentFailedData', object({ assignmentId: id('asg'), error: assignmentError }));

export interface AssignmentCancelledData { assignmentId: AssignmentId; reason: 'reassigned' | 'stopped' | 'plan_changed' | 'parent_cancelled' }
export const assignmentCancelledData: Schema<AssignmentCancelledData> = named('AssignmentCancelledData', object({
  assignmentId: id('asg'), reason: oneOf(['reassigned', 'stopped', 'plan_changed', 'parent_cancelled']),
}));

export interface AssignmentInterruptedData { assignmentId: AssignmentId }
export const assignmentInterruptedData: Schema<AssignmentInterruptedData> = named('AssignmentInterruptedData', object({ assignmentId: id('asg') }));

export interface AssignmentResumedData { assignmentId: AssignmentId; after: 'interrupted' | 'paused' }
export const assignmentResumedData: Schema<AssignmentResumedData> = named('AssignmentResumedData', object({
  assignmentId: id('asg'), after: oneOf(['interrupted', 'paused']),
}));

/** Internal progress reported by external providers (in thousands of United States dollars)04b Section 8 SubAgentHost.progress: Which assignment is made scope.assignmentId Lee; text It's text from an external program. Press.04b Writing string. */
export interface AssignmentProgressReportedData { providerId: string; text: string; stage?: string }
export const assignmentProgressReportedData: Schema<AssignmentProgressReportedData> = named('AssignmentProgressReportedData', object({
  providerId: subAgentProviderId, text: string(), stage: optional(string()),
}));

/** Evidence (in thousands of euros)04b Section 6.3: projection It's...buildEvidence The event within this assignment was calculated without a model (in the case of the I-25).
 * Provisional: 04b Section 6.3 states that the evidence from outside providers contains "the number of external reports"Evidence; write as an interface, without fields.*/
export interface Evidence {
  window: { fromSeq: Seq; toSeq: Seq; startedAt: EpochMs; endedAt: EpochMs };
  model: { calls: number; failed: number; inputTokens: number; outputTokens: number; costMicros?: number; currency?: string };
  tools: { total: number; ok: number; failed: number; rejected: number; byTool: Record<string, number> };
  notable: { seq: Seq; toolCallId: ToolCallId; summary: string; result: 'ok' | 'failed' | 'rejected'; files: number }[];  // Up to 20
  files: { path: string; op: FileEffect['op']; sha256?: string; lastWriteSeq: Seq }[];   // Merged by path up to 100
  artifacts: ArtifactId[];
  approvals: { approvalId: ApprovalId; decision: string }[];
  errors: { seq: Seq; summary: string }[];         // Up to 5 summaries of system-written errors
  messages: { sent: number; received: number };
  compactions: number;
  loopWarnings: number;
}
export const evidence: Schema<Evidence> = named('Evidence', object({
  window: object({ fromSeq: seqRef, toSeq: seqRef, startedAt: epochMs, endedAt: epochMs }),
  model: object({ calls: count, failed: count, inputTokens: count, outputTokens: count, costMicros: optional(count), currency: optional(nonEmpty) }),
  tools: object({ total: count, ok: count, failed: count, rejected: count, byTool: record(count) }),
  notable: array(object({ seq: seqRef, toolCallId: id('tcl'), summary: string(), result: oneOf(['ok', 'failed', 'rejected']), files: count }), { maxLength: 20 }),
  files: array(object({
    path: nonEmpty, op: oneOf(['create', 'modify', 'delete', 'move']), sha256: optional(sha256Hex), lastWriteSeq: seqRef,
  }), { maxLength: 100 }),
  artifacts: array(id('art')),
  approvals: array(object({ approvalId: id('apr'), decision: nonEmpty })),
  errors: array(object({ seq: seqRef, summary: string() }), { maxLength: 5 }),
  messages: object({ sent: count, received: count }),
  compactions: count,
  loopWarnings: count,
}));

/** Results returned (overhead)04b Section 2.3: assignment.reported Data. Evidence is generated by the system, summary It's the head's own statement.*/
export interface AssignmentReport {
  assignmentId: AssignmentId;
  to: Principal;
  outcome: 'completed' | 'failed' | 'cancelled';
  evidence: Evidence;
  summary?: ModelText;
  artifacts: ArtifactId[];
  error?: AssignmentError;             // When failed
}
export type AssignmentReportedData = AssignmentReport;
export const assignmentReport: Schema<AssignmentReport> = named('AssignmentReport', object({
  assignmentId: id('asg'), to: principal, outcome: oneOf(['completed', 'failed', 'cancelled']), evidence, summary: optional(modelText),
  artifacts: array(id('art')), error: optional(assignmentError),
}));
export const assignmentReportedData: Schema<AssignmentReportedData> = assignmentReport;

export interface AssignmentEventData {
  'assignment.created': AssignmentCreatedData;
  'assignment.started': AssignmentStartedData;
  'assignment.completed': AssignmentCompletedData;
  'assignment.failed': AssignmentFailedData;
  'assignment.cancelled': AssignmentCancelledData;
  'assignment.interrupted': AssignmentInterruptedData;
  'assignment.resumed': AssignmentResumedData;
  'assignment.progress_reported': AssignmentProgressReportedData;
  'assignment.reported': AssignmentReportedData;
}

// To fill in association: resumed, progress_reported Yes assignmentId (01 Section 3.4, end, 04b Section 16; the remaining documents are not written and are not requested for the time being.
// corr:01 Section 2.3 does not assign a link number, provisional optional I'm not sure.ModelText Possible history fullRef The blogger says: blobs Yes optional.
const ASSIGNMENT = { owner: '04', producers: ['orchestrator'], corr: 'optional' } as const;

export const ASSIGNMENT_EVENTS = defineEvents<AssignmentEventData>({
  'assignment.created': { ...ASSIGNMENT, scope: [], payload: assignmentCreatedData, blobs: 'none' },
  'assignment.started': { ...ASSIGNMENT, scope: [], payload: assignmentStartedData, blobs: 'none' },
  'assignment.completed': { ...ASSIGNMENT, scope: [], payload: assignmentCompletedData, blobs: 'none' },
  'assignment.failed': { ...ASSIGNMENT, scope: [], payload: assignmentFailedData, blobs: 'optional' },
  'assignment.cancelled': { ...ASSIGNMENT, scope: [], payload: assignmentCancelledData, blobs: 'none' },
  'assignment.interrupted': { ...ASSIGNMENT, scope: [], payload: assignmentInterruptedData, blobs: 'none' },
  'assignment.resumed': { ...ASSIGNMENT, scope: ['assignmentId'], payload: assignmentResumedData, blobs: 'none' },
  'assignment.progress_reported': {
    ...ASSIGNMENT, provenance: ['external'], scope: ['assignmentId'], payload: assignmentProgressReportedData, blobs: 'none',
  },
  'assignment.reported': { ...ASSIGNMENT, scope: [], payload: assignmentReportedData, blobs: 'optional' },
});
