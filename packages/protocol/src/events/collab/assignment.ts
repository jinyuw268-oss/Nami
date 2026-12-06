// assignment 领域（01 第 3.4 节；数据照 04b 第 2.3、6.3、8、16 节）。委派的状态全由这些事件推算（04b 第 3.3 节）；
// 不变量 I-07 靠 assignment.created 的 purpose、reason、trigger，I-25 靠 assignment.reported.evidence 能由 buildEvidence 重算。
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
  requester: Principal;                // 结果回传给谁
  purpose: AssignmentPurpose;
  attempt: number;                     // work：这个任务第几次干活委派，从 1 起；plan、consult 为 1
  provider: string;                    // SubAgentProviderId
  reason: 'initial' | 'reassigned' | 'retry' | 'reopened' | 'consult';
  inheritsFrom?: AssignmentId;         // 改派、重试、退回时的上一任
  trigger?: Seq;                       // reason 不是 initial 时，它兑现的那条改派、重试或退回事件（04b 第 5.3 节）
  carryOver?: 'evidence' | 'none';     // 改派时你的选择
  consultFor?: MessageId;              // 答疑委派对应的提问
  modelRef: ModelRef;                  // 开工时的模型（快照）
  layers: Layer[];                     // 这次能用的层，已取交集
}
export const assignmentCreatedData: Schema<AssignmentCreatedData> = named('AssignmentCreatedData', object({
  assignmentId: id('asg'), taskId: id('tsk'), assigneeAgentId: id('agt'), requester: principal, purpose: assignmentPurpose, attempt: positive,
  provider: subAgentProviderId, reason: oneOf(['initial', 'reassigned', 'retry', 'reopened', 'consult']), inheritsFrom: optional(id('asg')),
  trigger: optional(seqRef), carryOver: optional(oneOf(['evidence', 'none'])), consultFor: optional(id('msg')), modelRef, layers: array(layer),
}));

/** 委派失败的原因（04b 第 2.3 节）：message 是系统写的一句话，detail 是 fail 工具里模型写的理由。 */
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

/** 外部提供者报告的内部进展（04b 第 8 节 SubAgentHost.progress）：哪个委派在 scope.assignmentId 里；text 是外部程序给的文字，按 04b 写作 string。 */
export interface AssignmentProgressReportedData { providerId: string; text: string; stage?: string }
export const assignmentProgressReportedData: Schema<AssignmentProgressReportedData> = named('AssignmentProgressReportedData', object({
  providerId: subAgentProviderId, text: string(), stage: optional(string()),
}));

/** 证据（04b 第 6.3 节）：projection 的 buildEvidence 从这个委派范围内的事件算出，不经模型（I-25）。
 *  暂定：04b 第 6.3 节说外部提供者的证据里有“外部报告条数”，Evidence 里没有这一栏；照接口写，不另加字段。 */
export interface Evidence {
  window: { fromSeq: Seq; toSeq: Seq; startedAt: EpochMs; endedAt: EpochMs };
  model: { calls: number; failed: number; inputTokens: number; outputTokens: number; costMicros?: number; currency?: string };
  tools: { total: number; ok: number; failed: number; rejected: number; byTool: Record<string, number> };
  notable: { seq: Seq; toolCallId: ToolCallId; summary: string; result: 'ok' | 'failed' | 'rejected'; files: number }[];  // 至多 20 条
  files: { path: string; op: FileEffect['op']; sha256?: string; lastWriteSeq: Seq }[];   // 按路径合并，至多 100 条
  artifacts: ArtifactId[];
  approvals: { approvalId: ApprovalId; decision: string }[];
  errors: { seq: Seq; summary: string }[];         // 至多 5 条，系统写的错误摘要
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

/** 结果回传（04b 第 2.3 节）：assignment.reported 的数据。证据是系统生成的，summary 是负责人自己的说明（未核实）。 */
export interface AssignmentReport {
  assignmentId: AssignmentId;
  to: Principal;
  outcome: 'completed' | 'failed' | 'cancelled';
  evidence: Evidence;
  summary?: ModelText;
  artifacts: ArtifactId[];
  error?: AssignmentError;             // 失败时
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

// 必填关联：resumed、progress_reported 为 assignmentId（01 第 3.4 节末段、04b 第 16 节）；其余文档没写，暂定不要求。
// corr：01 第 2.3 节没给委派定关联号，暂定 optional。带 ModelText 的可能经 fullRef 引用大块内容，blobs 为 optional。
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
