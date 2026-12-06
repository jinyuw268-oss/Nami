// policy, approval, grant Events in three areas (01 Section 3.7; complete data in 05 Section 13.2, Type source 05 Section 3.1, 4.1, 5.2, 6.1, 7.3, 8.1, 12.2, 13.1).
// All by policy The result is that: observed, waiting disk (Section 13.2, 15).corr Fill toolCallId, fill the rest approvalId (05 Section 13.2)
// This document does not refer to tool.ts (tool.ts One-way quote here PermissionChange).
import { defineEvents } from '../catalog.js';
import { modelText, type EpochMs, type ModelText, type Seq } from '../envelope.js';
import {
  id, type AgentId, type ApprovalId, type AssignmentId, type DeviceId, type GrantId, type LeaseId, type McpServerId, type PlanId, type TaskId, type ToolCallId,
} from '../ids.js';
import { array, boolean, integer, literal, named, object, oneOf, optional, refine, string, union, type Schema } from '../schema.js';
import { actionCategory, appStrictness, type ActionCategory, type AppStrictness } from '../vocabulary.js';
import {
  appIdentity, approvalMode, epochMs, permissionCeiling, seqRef, sha256Hex,
  type AppIdentity, type ApprovalMode, type PermissionCeiling,
} from './shared.js';

const nonEmpty = string({ minLength: 1 });
const port = integer({ min: 0, max: 65535 });

/** How does a category come to be identified (Section 3.1 05).*/
export const RECOGNITIONS = ['boundary', 'fact', 'pattern', 'signal', 'declared', 'none'] as const;
export type Recognition = (typeof RECOGNITIONS)[number];
export const recognition: Schema<Recognition> = named('Recognition', oneOf(RECOGNITIONS));

/** Decision (Section 4.1.05).*/
export type PolicyDecision = 'allow' | 'ask' | 'deny' | 'handover';
export const policyDecision: Schema<PolicyDecision> = named('PolicyDecision', oneOf(['allow', 'ask', 'deny', 'handover']));

/** Rule Code (Section 4.1 05.)*/
export const RULE_CODES = [
  'C-40.1', 'C-40.2', 'C-40.3', 'C-40.4', 'C-40.5', 'C-40.6', 'C-41.payment', 'C-41.catastrophic', 'C-44',
  'mode.read_only', 'ceiling', 'protected', 'scheme', 'never_app', 'outward_app',
  'allow.base', 'allow.list', 'allow.grant', 'allow.once', 'allow.full_access', 'allow.net_all',
  'design.credential_entry', 'design.app_automation', 'design.opaque',
  'design.auto_exec_config', 'design.sandbox_escape', 'design.local_address',
  'hardening.outward',
  'budget',                            // Budget to ceiling requests, category internal;only for kind: 'budget" On the request, the decision will not lead to it (05 Section 8.5)
] as const;
export type RuleCode = (typeof RULE_CODES)[number];
export const ruleCode: Schema<RuleCode> = named('RuleCode', oneOf(RULE_CODES));

/** Targets for classification of results (Section 4.1.05).*/
export type ActionTarget =
  | { kind: 'path'; path: string; op: 'read' | 'write' | 'delete' | 'move' }
  | { kind: 'command'; key: string[]; text: string }
  | { kind: 'site'; host: string; port: number; scheme: string }
  | { kind: 'app'; app: AppIdentity }
  | { kind: 'mcp'; serverId: McpServerId; tool?: string }
  | { kind: 'outward'; channel: 'browser' | 'desktop'; to: string; label?: string }
  | { kind: 'none' };
export const actionTarget: Schema<ActionTarget> = named('ActionTarget', union(
  object({ kind: literal('path'), path: nonEmpty, op: oneOf(['read', 'write', 'delete', 'move']) }),
  object({ kind: literal('command'), key: array(string()), text: string() }),
  object({ kind: literal('site'), host: nonEmpty, port, scheme: nonEmpty }),
  object({ kind: literal('app'), app: appIdentity }),
  object({ kind: literal('mcp'), serverId: id('mcp'), tool: optional(nonEmpty) }),
  object({ kind: literal('outward'), channel: oneOf(['browser', 'desktop']), to: nonEmpty, label: optional(string()) }),
  object({ kind: literal('none') }),
));

/** (a) The classification of an action (Section 4.1 05); evidence It's a short sentence from the system.*/
export interface ClassifiedAction { category: ActionCategory; target: ActionTarget; recognizedBy: Recognition; evidence: string[] }
export const classifiedAction: Schema<ClassifiedAction> = named('ClassifiedAction', object({
  category: actionCategory, target: actionTarget, recognizedBy: recognition, evidence: array(string()),
}));

/** Website rules (Section 5.2 05.*/
export interface SiteRule { host: string; subdomains: boolean; ports?: number[] }
export const siteRule: Schema<SiteRule> = named('SiteRule', object({ host: nonEmpty, subdomains: boolean(), ports: optional(array(port)) }));

/** Scope of authorization (Section 6.1 05); responses to clearances and approval.resolved.scope Take the same table, and the interface press this table to text.*/
export const GRANT_SCOPES = Object.freeze(['once', 'task', 'always'] as const);
export type GrantScope = (typeof GRANT_SCOPES)[number];
export const grantScope: Schema<GrantScope> = named('GrantScope', oneOf(GRANT_SCOPES));

/** Subject of authorization (Section 6.1 05.)*/
export type GrantMatcher =
  | { kind: 'path'; category: 'fs_outside' | 'fs_delete' | 'secrets' | 'system_config' | 'auto_exec_config' | 'sandbox_escape';
      root: string; subtree: boolean; ops: ('read' | 'write' | 'delete')[] }
  | { kind: 'command'; category: ActionCategory; key: string[] }
  | { kind: 'site'; rule: SiteRule }
  | { kind: 'any_site'; channel: 'browser' }
  | { kind: 'app'; app: AppIdentity; matchSigner: boolean }
  | { kind: 'mcp'; category: 'mcp_connect' | 'mcp_write'; serverId: McpServerId; configHash?: string; tool?: string }
  | { kind: 'plugin_tool'; providerId: string; tool: string }
  | { kind: 'outward'; category: 'send' | 'publish' | 'submit'; channel: 'browser' | 'desktop'; to: string };
export const grantMatcher: Schema<GrantMatcher> = named('GrantMatcher', union(
  object({
    kind: literal('path'), category: oneOf(['fs_outside', 'fs_delete', 'secrets', 'system_config', 'auto_exec_config', 'sandbox_escape']),
    root: nonEmpty, subtree: boolean(), ops: array(oneOf(['read', 'write', 'delete'])),
  }),
  object({ kind: literal('command'), category: actionCategory, key: array(string()) }),
  object({ kind: literal('site'), rule: siteRule }),
  object({ kind: literal('any_site'), channel: literal('browser') }),
  object({ kind: literal('app'), app: appIdentity, matchSigner: boolean() }),
  object({ kind: literal('mcp'), category: oneOf(['mcp_connect', 'mcp_write']), serverId: id('mcp'), configHash: optional(sha256Hex), tool: optional(nonEmpty) }),
  object({ kind: literal('plugin_tool'), providerId: nonEmpty, tool: nonEmpty }),
  object({ kind: literal('outward'), category: oneOf(['send', 'publish', 'submit']), channel: oneOf(['browser', 'desktop']), to: nonEmpty }),
));

/** grant.created 05. Section 6.1.*/
export interface Grant {
  grantId: GrantId; kind: 'action' | 'site' | 'desktop_app';
  scope: GrantScope; rootTaskId?: TaskId;
  matcher: GrantMatcher;
  appliesTo: 'team' | { agentId: AgentId };
  origin: { kind: 'approval'; approvalId: ApprovalId } | { kind: 'plan'; planId: PlanId; revision: number } | { kind: 'settings' };
  leaseId?: LeaseId; strictness?: AppStrictness;
}
// Section 6.1, 6.3: task, once Required rootTaskId; once For desktop software only, binding leaseId Only for the lease.Agent; task, always The whole team.
export const grant: Schema<Grant> = named('Grant', refine(
  object({
    grantId: id('grt'), kind: oneOf(['action', 'site', 'desktop_app']), scope: grantScope, rootTaskId: optional(id('tsk')),
    matcher: grantMatcher,
    appliesTo: union(literal('team'), object({ agentId: id('agt') })),
    origin: union(
      object({ kind: literal('approval'), approvalId: id('apr') }),
      object({ kind: literal('plan'), planId: id('pln'), revision: integer({ min: 1 }) }),
      object({ kind: literal('settings') }),
    ),
    leaseId: optional(id('lse')), strictness: optional(appStrictness),
  }),
  'task、once 必填 rootTaskId；once 只用于桌面软件、绑定 leaseId、appliesTo 为那个 Agent；task、always 的 appliesTo 为 team（05 第 6.1、6.3 节）',
  (g) => (g.scope === 'always' || g.rootTaskId !== undefined) && (g.scope !== 'once' || (g.kind === 'desktop_app' && g.leaseId !== undefined))
    && ((g.scope === 'once') === (g.appliesTo !== 'team')),
));
export type GrantCreatedData = Grant;
export const grantCreatedData: Schema<GrantCreatedData> = grant;

export interface GrantRevokedData { grantId: GrantId; reason: 'user' | 'task_ended' | 'lease_ended' | 'superseded' }
export const grantRevokedData: Schema<GrantRevokedData> = object({ grantId: id('grt'), reason: oneOf(['user', 'task_ended', 'lease_ended', 'superseded']) });

/** request_permission It's...change (05 Section 7.3); 04 ToolCallFacts.permission Put it right there.*/
export type PermissionChange =
  | { kind: 'site'; host: string; subdomains?: boolean; port?: number }
  | { kind: 'path'; path: string; access: 'read' | 'write' | 'delete' }
  | { kind: 'desktop_app'; app: string }
  | { kind: 'command'; command: string }
  | { kind: 'mcp_tool'; serverId: McpServerId; tool: string };
export const permissionChange: Schema<PermissionChange> = named('PermissionChange', union(
  object({ kind: literal('site'), host: nonEmpty, subdomains: optional(boolean()), port: optional(port) }),
  object({ kind: literal('path'), path: nonEmpty, access: oneOf(['read', 'write', 'delete']) }),
  object({ kind: literal('desktop_app'), app: nonEmpty }),
  object({ kind: literal('command'), command: nonEmpty }),
  object({ kind: literal('mcp_tool'), serverId: id('mcp'), tool: nonEmpty }),
));

// - Request for approval (Section 8.1 05) -

export type ApprovalKind = 'action' | 'handover' | 'budget' | 'sandbox_denied' | 'permission';
export const approvalKind: Schema<ApprovalKind> = named('ApprovalKind', oneOf(['action', 'handover', 'budget', 'sandbox_denied', 'permission']));

export interface AskOptions {
  answers: ('approve' | 'deny' | 'handover_done' | 'handover_declined' | 'raise_budget' | 'unlimited_budget' | 'keep_paused')[];
  scopes: GrantScope[];
  objects: { default: GrantMatcher; wider?: GrantMatcher }[];
}
export const askOptions: Schema<AskOptions> = named('AskOptions', object({
  answers: array(oneOf(['approve', 'deny', 'handover_done', 'handover_declined', 'raise_budget', 'unlimited_budget', 'keep_paused'])),
  scopes: array(grantScope),
  objects: array(object({ default: grantMatcher, wider: optional(grantMatcher) })),
}));

/** approval.requested (v) Data (Section 8.1); reason Yes.Agent The rest is written by the system.*/
export interface ApprovalRequest {
  approvalId: ApprovalId;
  kind: ApprovalKind;
  agentId?: AgentId;
  rootTaskId?: TaskId; toolCallId?: ToolCallId;
  call?: { tool: string; argsHash: string; assignmentId?: AssignmentId };
  subject: { kind: 'tool_call'; stage: 'pre' | 'dispatch' } | { kind: 'interception'; seq: Seq }
         | { kind: 'mcp_connect'; serverId: McpServerId; configHash: string } | { kind: 'budget' };
  action: { summary: string; category: ActionCategory; target: ActionTarget; items: ClassifiedAction[];
            facts: { label: string; value: string; recognizedBy: Recognition }[] };
  external?: { from: 'page' | 'app' | 'mcp'; text: string }[];
  consequence: { text: string; reversible: 'yes' | 'partly' | 'no' | 'unknown' };
  reason?: ModelText;
  rule: RuleCode;
  options: AskOptions;   // No, I'm not.deadline: no deadline for requests to be answered (05 § 8.3)
  route: 'user' | 'reviewer';
  group: string;
}
// toolCallId- Yes, I do.call Yes, no, no, no.rule Yes.budget, the category is internal No, no, no, no.budget.
export const approvalRequest: Schema<ApprovalRequest> = named('ApprovalRequest', refine(refine(
  object({
    approvalId: id('apr'), kind: approvalKind, agentId: optional(id('agt')), rootTaskId: optional(id('tsk')), toolCallId: optional(id('tcl')),
    call: optional(object({ tool: nonEmpty, argsHash: sha256Hex, assignmentId: optional(id('asg')) })),
    subject: union(
      object({ kind: literal('tool_call'), stage: oneOf(['pre', 'dispatch']) }),
      object({ kind: literal('interception'), seq: seqRef }),
      object({ kind: literal('mcp_connect'), serverId: id('mcp'), configHash: sha256Hex }),
      object({ kind: literal('budget') }),
    ),
    action: object({
      summary: string(), category: actionCategory, target: actionTarget, items: array(classifiedAction),
      facts: array(object({ label: nonEmpty, value: string(), recognizedBy: recognition })),
    }),
    external: optional(array(object({ from: oneOf(['page', 'app', 'mcp']), text: string() }))),
    consequence: object({ text: string(), reversible: oneOf(['yes', 'partly', 'no', 'unknown']) }),
    reason: optional(modelText),
    rule: ruleCode,
    options: askOptions,
    route: oneOf(['user', 'reviewer']),
    group: nonEmpty,
  }),
  'toolCallId 有值时必填 call，没有时不填（05 第 8.1 节 Z-185）',
  (request) => (request.toolCallId === undefined) === (request.call === undefined),
),
  'kind 为 budget 的请求 rule 是 budget、action.category 是 internal；别的请求不用 budget（05 第 8.5 节 Z-375）',
  (request) => request.kind === 'budget' ? request.rule === 'budget' && request.action.category === 'internal' : request.rule !== 'budget',
));
export type ApprovalRequestedData = ApprovalRequest;
export const approvalRequestedData: Schema<ApprovalRequestedData> = approvalRequest;

/** Your answer (05 § 12.2); note You wrote it, not the model text.*/
export type ApprovalAnswer =
  | { kind: 'approve'; scope: GrantScope; objects?: GrantMatcher[]; anySite?: boolean; note?: string }
  | { kind: 'deny'; note?: string }
  | { kind: 'handover_done' } | { kind: 'handover_declined' }
  | { kind: 'budget'; raiseToMicros?: number; unlimited?: boolean } | { kind: 'keep_paused' };
export const approvalAnswer: Schema<ApprovalAnswer> = named('ApprovalAnswer', union(
  object({
    kind: literal('approve'), scope: grantScope, objects: optional(array(grantMatcher)), anySite: optional(boolean()), note: optional(string()),
  }),
  object({ kind: literal('deny'), note: optional(string()) }),
  object({ kind: literal('handover_done') }),
  object({ kind: literal('handover_declined') }),
  object({ kind: literal('budget'), raiseToMicros: optional(integer({ min: 0 })), unlimited: optional(boolean()) }),
  object({ kind: literal('keep_paused') }),
));

/** Reasons for cancellation (Section 12.2 05); service_restart: Re-opening pending requests are scrapped and not recorded as rejected (Section 8.3 05).*/
export type AbortReason = 'stopped' | 'reassigned' | 'paused' | 'takeover' | 'plan_changed' | 'abandoned' | 'superseded' | 'service_restart';
export const abortReason: Schema<AbortReason> = named('AbortReason', oneOf([
  'stopped', 'reassigned', 'paused', 'takeover', 'plan_changed', 'abandoned', 'superseded', 'service_restart',
]));

export interface ApprovalResolvedData {
  approvalId: ApprovalId; decision: 'approved' | 'denied' | 'done' | 'aborted'; scope?: GrantScope;
  by: 'user' | 'service_restart' | 'reviewer' | 'grant' | 'mode_change' | 'system';   // No, I'm not.timeout;back-to-back time by: reviewer Add reviewer.failed
  answer?: ApprovalAnswer; grantIds?: GrantId[];
  abortReason?: AbortReason; handover?: 'user_done' | 'user_declined';
  reviewer?: { id: string; rationale?: ModelText; failed?: 'timeout' | 'error' };   // failed: Timeout for trial, error or failure to execute, not at this time rationale (05 Section 11)
}
// Section 8.2: Forfeiture approval.resolved (aborted I'm not sure.
export const approvalResolvedData: Schema<ApprovalResolvedData> = named('ApprovalResolvedData', refine(
  object({
    approvalId: id('apr'), decision: oneOf(['approved', 'denied', 'done', 'aborted']), scope: optional(grantScope),
    by: oneOf(['user', 'service_restart', 'reviewer', 'grant', 'mode_change', 'system']),
    answer: optional(approvalAnswer), grantIds: optional(array(id('grt'))),
    abortReason: optional(abortReason), handover: optional(oneOf(['user_done', 'user_declined'])),
    reviewer: optional(object({ id: nonEmpty, rationale: optional(modelText), failed: optional(oneOf(['timeout', 'error'])) })),
  }),
  'decision 为 aborted 时带 abortReason（05 第 8.2 节）',
  (resolved) => resolved.decision !== 'aborted' || resolved.abortReason !== undefined,
));

// approval.already_resolved It's...details (05 Section 8.2,08 Section 7.3 in original: all the ones that have been determined approval.resolved No, not the late ones.
// decision, scope, by Take it to the data.deviceId, at Take it out of the envelope.actor.deviceId (cell phone order) and ts, seq It's its serial number.
export interface ApprovalResolutionSummary {
  decision: ApprovalResolvedData['decision']; scope?: GrantScope; by: ApprovalResolvedData['by'];
  deviceId?: DeviceId; at: EpochMs; seq: Seq;
}
export interface AlreadyResolvedDetails { resolution: ApprovalResolutionSummary }
export const approvalResolutionSummary: Schema<ApprovalResolutionSummary> = named('ApprovalResolutionSummary', object({
  decision: oneOf(['approved', 'denied', 'done', 'aborted']), scope: optional(grantScope),
  by: oneOf(['user', 'service_restart', 'reviewer', 'grant', 'mode_change', 'system']),
  deviceId: optional(id('dev')), at: epochMs, seq: seqRef,
}));
export const alreadyResolvedDetails: Schema<AlreadyResolvedDetails> = named('AlreadyResolvedDetails', object({ resolution: approvalResolutionSummary }));

/** The trial is returned to you or is stopped three times in the same mission, 20 times in total (Section 05, 11, 15); and has been waiting for your answer since the return, no.deadline. */
export interface ApprovalEscalatedData { approvalId: ApprovalId; reason: 'escalate' | 'repeated_blocks' }
export const approvalEscalatedData: Schema<ApprovalEscalatedData> = object({
  approvalId: id('apr'), reason: oneOf(['escalate', 'repeated_blocks']),
});

// - Determination, slotting, ceiling, setting (Section 13.1, 13.2) -

export interface PolicyDecidedData {
  toolCallId?: ToolCallId; category: ActionCategory; decision: PolicyDecision; rule: RuleCode; mode: ApprovalMode; grantId?: GrantId;
  stage: 'pre' | 'dispatch' | 'interception';
  subject: 'tool_call' | 'dispatch' | 'interception' | 'mcp_connect';
  actions: ClassifiedAction[];
  globalMode: ApprovalMode; approvalId?: ApprovalId;
  rulesVersion: string;
}
export const policyDecidedData: Schema<PolicyDecidedData> = refine(
  object({
    toolCallId: optional(id('tcl')), category: actionCategory, decision: policyDecision, rule: ruleCode, mode: approvalMode, grantId: optional(id('grt')),
    stage: oneOf(['pre', 'dispatch', 'interception']),
    subject: oneOf(['tool_call', 'dispatch', 'interception', 'mcp_connect']),
    actions: array(classifiedAction),
    globalMode: approvalMode, approvalId: optional(id('apr')),
    rulesVersion: nonEmpty,
  }),
  '判定不会得出 budget，它只用在预算请求上（05 第 8.5 节 Z-375）',
  (decided) => decided.rule !== 'budget',
);

/** H1 The sponsors of the maturity retreat are the systems (Section 2.4, 13.2).*/
export interface PolicyModeChangedData { from: ApprovalMode; to: ApprovalMode }
export const policyModeChangedData: Schema<PolicyModeChangedData> = object({ from: approvalMode, to: approvalMode });

export interface PolicyCeilingAppliedData {
  agentId: AgentId; requested: PermissionCeiling; effective: PermissionCeiling; rootTaskId: TaskId; clipped: (keyof PermissionCeiling)[];
}
export const policyCeilingAppliedData: Schema<PolicyCeilingAppliedData> = object({
  agentId: id('agt'), requested: permissionCeiling, effective: permissionCeiling, rootTaskId: id('tsk'),
  clipped: array(oneOf(['maxMode', 'layers', 'apps', 'mcpServers'])),
});

/** 05 Section 13.1; only the time limit for the trial is set, actionMs, handoverMs Delete...*/
export interface PolicySettings {
  timeouts: { reviewerMs: number };
  pauseOnUserInput: boolean; reviewer: { enabled: boolean; reviewerId?: string };
  hardening: { fullAccessExpiry: boolean; phoneLowRiskOnly: boolean };
  readOnlyPluginTools: { providerId: string; tool: string }[];
}
const duration = integer({ min: 0 });
const settingsFields = {
  timeouts: object({ reviewerMs: duration }),
  pauseOnUserInput: boolean(),
  reviewer: object({ enabled: boolean(), reviewerId: optional(nonEmpty) }),
  hardening: object({ fullAccessExpiry: boolean(), phoneLowRiskOnly: boolean() }),
  readOnlyPluginTools: array(object({ providerId: nonEmpty, tool: nonEmpty })),
};
export const policySettings: Schema<PolicySettings> = named('PolicySettings', object(settingsFields));

export interface PolicySettingsChangedData { changes: Partial<PolicySettings> }
export const policySettingsChangedData: Schema<PolicySettingsChangedData> = object({
  changes: object({
    timeouts: optional(settingsFields.timeouts), pauseOnUserInput: optional(settingsFields.pauseOnUserInput),
    reviewer: optional(settingsFields.reviewer), hardening: optional(settingsFields.hardening),
    readOnlyPluginTools: optional(settingsFields.readOnlyPluginTools),
  }),
});

// Contents

export interface PolicyEventData {
  'policy.decided': PolicyDecidedData;
  'policy.mode_changed': PolicyModeChangedData;
  'policy.ceiling_applied': PolicyCeilingAppliedData;
  'policy.settings_changed': PolicySettingsChangedData;
  'approval.requested': ApprovalRequestedData;
  'approval.resolved': ApprovalResolvedData;
  'approval.escalated': ApprovalEscalatedData;
  'grant.created': GrantCreatedData;
  'grant.revoked': GrantRevokedData;
}

// Subject: 05 Section 13.2"scope Fill Agent"and its root mission, mission, assignment, by whichever one is in the interface.PolicyInput Yes, I do.agentId, rootTaskId 05 Section 4.1;
// Slotting, setting, delegation of authority and budget requests not necessarily Agent No. 05. Section 13.2 does not contain any of the required numbers.optional (01 Section 2.3 )
export const POLICY_EVENTS = defineEvents<PolicyEventData>({
  'policy.decided': { owner: '05', producers: ['policy'], scope: ['agentId', 'rootTaskId'], corr: 'optional', payload: policyDecidedData, blobs: 'none' },
  'policy.mode_changed': { owner: '05', producers: ['policy'], scope: [], corr: 'optional', payload: policyModeChangedData, blobs: 'none' },
  'policy.ceiling_applied': {
    owner: '05', producers: ['policy'], scope: ['agentId', 'rootTaskId'], corr: 'optional', payload: policyCeilingAppliedData, blobs: 'none',
  },
  'policy.settings_changed': { owner: '05', producers: ['policy'], scope: [], corr: 'optional', payload: policySettingsChangedData, blobs: 'none' },
  'approval.requested': { owner: '05', producers: ['policy'], scope: [], corr: 'required', payload: approvalRequestedData, blobs: 'optional' },
  'approval.resolved': { owner: '05', producers: ['policy'], scope: [], corr: 'required', payload: approvalResolvedData, blobs: 'optional' },
  'approval.escalated': { owner: '05', producers: ['policy'], scope: [], corr: 'required', payload: approvalEscalatedData, blobs: 'none' },
  'grant.created': { owner: '05', producers: ['policy'], scope: [], corr: 'optional', payload: grantCreatedData, blobs: 'none' },
  'grant.revoked': { owner: '05', producers: ['policy'], scope: [], corr: 'optional', payload: grantRevokedData, blobs: 'none' },
});
