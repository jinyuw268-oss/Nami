// tool, mcp, skill Events in three areas (01 Section 3.6; complete data in 04 Section 5.2, 5.7, 8.2, 8.4, 9, 11)observed (04 Section 5.7)
// An event called by a tool corr Use toolCallId (01 Section 2.3. Unidirectional references in this document)policy.ts It's...PermissionChange, policy.ts Not here.
import { defineEvents } from '../catalog.js';
import { blobRef, trustLevel, type BlobRef, type TrustLevel } from '../envelope.js';
import {
  id, type AgentId, type ApprovalId, type ComputerSessionId, type LeaseId, type McpServerId, type ModelCallId, type ToolCallId,
} from '../ids.js';
import { array, boolean, integer, json, literal, named, object, oneOf, optional, record, refine, string, union, type Schema } from '../schema.js';
import { actionCategory, type ActionCategory } from '../vocabulary.js';
import { permissionChange, type PermissionChange } from './policy.js';
import {
  declaredEffect, fileEffect, layer, sandboxMode, sha256Hex, skillId, type DeclaredEffect, type FileEffect, type Layer, type SandboxMode, type SkillId,
} from './shared.js';

const nonEmpty = string({ minLength: 1 });
// 03 In the spelling of Article 2.1, section 4; MCP The external name of the plugin tool with third parties is mapped to it (04 Section 5.1, 8.3).
const exposedName = string({ pattern: /^[a-z][a-z0-9_]{0,63}$/ });

/** The facts calculated by the tool from the parameters (04 Section 5.2) are referred to the 05 classification, which determines.*/
export interface ToolCallFacts {
  tool: string;
  category: ActionCategory;
  layer?: Layer;
  readOnly: boolean;
  paths?: { path: string; access: 'read' | 'write' | 'delete' | 'move_from' | 'move_to' | 'execute' }[];
  urls?: string[];
  app?: { id?: string; name: string };
  external?: { kind: 'send' | 'publish' | 'submit' | 'pay'; target?: string };
  program?: { command: string; downloadsFirst: boolean; cwd?: string };
  permission?: PermissionChange;
  input?: { newline: boolean; chords: string[] };
  destructive?: boolean;
  mcp?: { serverId: McpServerId; tool: string; readOnly: boolean };
  plugin?: { providerId: string; tool: string };   // Third-party plugin tools: tool is the original name, read-only (providerId, tool- Yes.
  summary: string;
}
export const toolCallFacts: Schema<ToolCallFacts> = named('ToolCallFacts', object({
  tool: nonEmpty,
  category: actionCategory,
  layer: optional(layer),
  readOnly: boolean(),
  paths: optional(array(object({ path: nonEmpty, access: oneOf(['read', 'write', 'delete', 'move_from', 'move_to', 'execute']) }))),
  urls: optional(array(nonEmpty)),
  app: optional(object({ id: optional(nonEmpty), name: string() })),
  external: optional(object({ kind: oneOf(['send', 'publish', 'submit', 'pay']), target: optional(string()) })),
  program: optional(object({ command: string(), downloadsFirst: boolean(), cwd: optional(nonEmpty) })),
  permission: optional(permissionChange),
  input: optional(object({ newline: boolean(), chords: array(nonEmpty) })),
  destructive: optional(boolean()),
  mcp: optional(object({ serverId: id('mcp'), tool: nonEmpty, readOnly: boolean() })),
  plugin: optional(object({ providerId: nonEmpty, tool: nonEmpty })),
  summary: string(),
}));

// ---- tool.* (04 Section 5.7) -

// The tool name is not recognized (04 Section 5.7): As usual, it is not a tool name.providerId, providerTrust I don't write.category Yes unknown, facts (a) is empty; tool Only non-empty (model given not necessarily in the #03 version).
export interface ToolCallRequestedData {
  toolCallId: ToolCallId; agentId: AgentId; modelCallId: ModelCallId;
  tool: string; category: ActionCategory; args: unknown; summary: string;
  batchIndex: number; batchSize: number;
  providerId?: string; layer?: Layer; readOnly: boolean;
  providerTrust?: TrustLevel;
  facts: ToolCallFacts | Record<string, never>;
  argsHash: string;
  retryOf?: ToolCallId;
  declaredEffect?: DeclaredEffect;     // Models are self-reported in parameters, and are listed separately for distribution of decision comparisons (Section 4.1.05)
}
export const toolCallRequestedData: Schema<ToolCallRequestedData> = object({
  toolCallId: id('tcl'), agentId: id('agt'), modelCallId: id('mdl'),
  tool: nonEmpty, category: actionCategory, args: json(), summary: string(),
  batchIndex: integer({ min: 0 }), batchSize: integer({ min: 1 }),
  providerId: optional(nonEmpty), layer: optional(layer), readOnly: boolean(),
  providerTrust: optional(trustLevel),
  facts: union(toolCallFacts, named('UnknownToolFacts', object({}))),
  argsHash: sha256Hex,
  retryOf: optional(id('tcl')),
  declaredEffect: optional(declaredEffect),
});

/** sandbox: Only achieved Tool.boundary The tool (orders and document tools for the environmental start-up process) was written and this operation was not in the system sandbox (04 Section 5.7).*/
export interface ToolCallStartedData {
  toolCallId: ToolCallId; computerSessionId?: ComputerSessionId; summary: string; leaseId?: LeaseId; sandbox?: SandboxMode;
}
export const toolCallStartedData: Schema<ToolCallStartedData> = object({
  toolCallId: id('tcl'), computerSessionId: optional(id('cps')), summary: string(), leaseId: optional(id('lse')), sandbox: optional(sandboxMode),
});

// offset: this path output the number of characters received before, press UTF-16 Code, 0, same model.output_delta (01 Section 3.6)
export interface ToolOutputDeltaData { toolCallId: ToolCallId; stream: 'stdout' | 'stderr'; offset: number; text: string }
export const toolOutputDeltaData: Schema<ToolOutputDeltaData> = object({
  toolCallId: id('tcl'), stream: oneOf(['stdout', 'stderr']), offset: integer({ min: 0 }), text: string(),
});

/** The process of the front-officed command (04 Section 5.7): only the tools used to execute the environmental operating order, reaped The #0 is #0, leftovers Do not write for empty time; close and fail in the same way.*/
export interface ReapedLeftovers {
  reaped?: number;                                  // Number of residual processes that end after the main process exits (06 Section 4.5 3a Step)
  leftovers?: { pid: number; command: string }[];   // Run out of process group, only report the offspring who don't end.
}
const reapedLeftovers = {
  reaped: optional(integer({ min: 0 })),
  leftovers: optional(array(object({ pid: integer({ min: 0 }), command: string() }))),
};

export interface ToolCallFinishedData extends ReapedLeftovers {
  toolCallId: ToolCallId; ok: boolean; exitCode?: number; result: BlobRef; effects: FileEffect[];
  effectsComplete: boolean;
  netHosts?: string[];
  durationMs: number;
}
export const toolCallFinishedData: Schema<ToolCallFinishedData> = object({
  toolCallId: id('tcl'), ok: boolean(), exitCode: optional(integer()), result: blobRef, effects: array(fileEffect),
  effectsComplete: boolean(),
  netHosts: optional(array(nonEmpty)),
  durationMs: integer({ min: 0 }),
  ...reapedLeftovers,
});

/** The type of fault in the pipe itself (04 § 5.7).*/
export const PIPELINE_ERROR_KINDS = [
  'invalid_args', 'unknown_tool', 'timeout', 'cancelled', 'computer_unavailable', 'mcp_error', 'exception', 'policy_held', 'secret_in_args',
] as const;
export type PipelineErrorKind = (typeof PIPELINE_ERROR_KINDS)[number];
export const pipelineErrorKind: Schema<PipelineErrorKind> = named('PipelineErrorKind', oneOf(PIPELINE_ERROR_KINDS));
/** Type of error declared by the tool provider (04 Section 5.7): The tool provider lists the values in its own chapter, which is only required as non-empty.*/
export type ToolErrorCode = string;
export const toolErrorCode: Schema<ToolErrorCode> = named('ToolErrorCode', nonEmpty);

export interface ToolCallFailedData extends ReapedLeftovers {
  toolCallId: ToolCallId;
  error: { kind: PipelineErrorKind | ToolErrorCode; message: string };
  approvalId?: ApprovalId;
  started: boolean;
  cause?: 'stop' | 'timeout' | 'takeover' | 'urgent_instruction';
  outcome?: 'not_done' | 'partial' | 'unknown';
  effects?: FileEffect[];
  effectsComplete?: boolean;
}
// 04 Section 5.7: kind Yes policy_held Time approvalId And will fill it with, outcome Yes not_done.
export const toolCallFailedData: Schema<ToolCallFailedData> = refine(
  object({
    toolCallId: id('tcl'),
    error: object({ kind: union(pipelineErrorKind, toolErrorCode), message: string() }),
    approvalId: optional(id('apr')),
    started: boolean(),
    cause: optional(oneOf(['stop', 'timeout', 'takeover', 'urgent_instruction'])),
    outcome: optional(oneOf(['not_done', 'partial', 'unknown'])),
    effects: optional(array(fileEffect)),
    effectsComplete: optional(boolean()),
    ...reapedLeftovers,
  }),
  'kind 为 policy_held 时带 approvalId、outcome 为 not_done（04 第 5.7 节）',
  (failed) => failed.error.kind !== 'policy_held' || (failed.approvalId !== undefined && failed.outcome === 'not_done'),
);

export interface ToolCallRejectedData {
  toolCallId: ToolCallId;
  by: 'policy' | 'user' | 'takeover' | 'stop' | 'skipped' | 'paused' | 'handover' | 'interrupted';   // No, I'm not.timeout; interrupted: requested at restart, not started (including approval)
  approvalId?: ApprovalId; handover?: 'user_done' | 'user_declined';
}
// 04 Section 5.3 Step 3: The statement you gave yourself is finished.
export const toolCallRejectedData: Schema<ToolCallRejectedData> = refine(
  object({
    toolCallId: id('tcl'),
    by: oneOf(['policy', 'user', 'takeover', 'stop', 'skipped', 'paused', 'handover', 'interrupted']),
    approvalId: optional(id('apr')), handover: optional(oneOf(['user_done', 'user_declined'])),
  }),
  'by 为 handover 时带 handover（04 第 5.3 节）',
  (rejected) => rejected.by !== 'handover' || rejected.handover !== undefined,
);

export interface ToolCallInterruptedData { toolCallId: ToolCallId; outcome: 'unknown' }
export const toolCallInterruptedData: Schema<ToolCallInterruptedData> = object({ toolCallId: id('tcl'), outcome: literal('unknown') });

// ---- mcp.* (04 § 8.2 8.4) -

// Provisional: secretSlot Yes 03 Section 8 SecretSlot, shared.ts Not yet. All we need is a non-empty string.
const secretRef = object({ secretSlot: nonEmpty });
const valueOrSecret = union(string(), secretRef);

/** MCP Server configuration (04 Section 8.2): Keys are not included, only keys; no system sandbox, no sandbox One.configHash Just...transport. */
export interface McpServerConfig {
  serverId: McpServerId;
  name: string;
  transport:
    | { kind: 'stdio'; command: string; args: string[]; cwd: 'workspace' | string; env: Record<string, string | { secretSlot: string }> }
    | { kind: 'http'; url: string; headers: Record<string, string | { secretSlot: string }> };
  readOnlyTools: { tool: string }[];   // Recognize (this server, original tool name) without tool description (04 Section 8.2)
  enabledFor: 'all' | AgentId[];
  configHash: string;
}
export const mcpServerConfig: Schema<McpServerConfig> = named('McpServerConfig', object({
  serverId: id('mcp'),
  name: nonEmpty,
  transport: union(
    object({ kind: literal('stdio'), command: nonEmpty, args: array(string()), cwd: nonEmpty, env: record(valueOrSecret) }),
    object({ kind: literal('http'), url: nonEmpty, headers: record(valueOrSecret) }),
  ),
  readOnlyTools: array(object({ tool: nonEmpty })),
  enabledFor: union(literal('all'), array(id('agt'))),
  configHash: sha256Hex,
}));
export type McpServerConfiguredData = McpServerConfig;
export const mcpServerConfiguredData: Schema<McpServerConfiguredData> = mcpServerConfig;

export interface McpServerRemovedData { serverId: McpServerId }
export const mcpServerRemovedData: Schema<McpServerRemovedData> = object({ serverId: id('mcp') });

export interface McpServerConnectedData {
  serverId: McpServerId; transport: 'stdio' | 'http'; protocolVersion: string; era: 'modern' | 'legacy'; serverInfo?: { name: string; version?: string };
}
export const mcpServerConnectedData: Schema<McpServerConnectedData> = object({
  serverId: id('mcp'), transport: oneOf(['stdio', 'http']), protocolVersion: nonEmpty, era: oneOf(['modern', 'legacy']),
  serverInfo: optional(object({ name: string(), version: optional(string()) })),
});

export interface McpServerDisconnectedData {
  serverId: McpServerId; reason: 'idle' | 'crashed' | 'removed' | 'error' | 'service_stopping'; exitCode?: number; message?: string; disabled?: boolean;
}
export const mcpServerDisconnectedData: Schema<McpServerDisconnectedData> = object({
  serverId: id('mcp'), reason: oneOf(['idle', 'crashed', 'removed', 'error', 'service_stopping']), exitCode: optional(integer()),
  message: optional(string()), disabled: optional(boolean()),
});

export interface McpToolsListedData {
  serverId: McpServerId;
  tools: { name: string; exposedAs: string; readOnlyHint?: boolean; readOnly: boolean }[];
  descriptions: BlobRef;
  added: string[]; removed: string[];
}
export const mcpToolsListedData: Schema<McpToolsListedData> = object({
  serverId: id('mcp'),
  tools: array(object({ name: nonEmpty, exposedAs: exposedName, readOnlyHint: optional(boolean()), readOnly: boolean() })),
  descriptions: blobRef,
  added: array(nonEmpty), removed: array(nonEmpty),
});

// ---- skill.* (04 § 9) -

// tentatively: 01 Section 3.6 has been written only source This field name, 04 Section 9 does not specify how it should be written; first, it is written as a non-empty string (e. g. source)SkillSource It's...id: installed).
export interface SkillInstalledData { skillId: SkillId; source: string }
export const skillInstalledData: Schema<SkillInstalledData> = object({ skillId, source: nonEmpty });
export interface SkillRemovedData { skillId: SkillId; source: string }
export const skillRemovedData: Schema<SkillRemovedData> = object({ skillId, source: nonEmpty });

export interface SkillUsedData { agentId: AgentId; skillId: SkillId; modelCallId: ModelCallId; via: 'use_skill' }
export const skillUsedData: Schema<SkillUsedData> = object({ agentId: id('agt'), skillId, modelCallId: id('mdl'), via: literal('use_skill') });

// Contents

export interface ToolEventData {
  'tool.call_requested': ToolCallRequestedData;
  'tool.call_started': ToolCallStartedData;
  'tool.output_delta': ToolOutputDeltaData;
  'tool.call_finished': ToolCallFinishedData;
  'tool.call_failed': ToolCallFailedData;
  'tool.call_rejected': ToolCallRejectedData;
  'tool.call_interrupted': ToolCallInterruptedData;
  'mcp.server_configured': McpServerConfiguredData;
  'mcp.server_removed': McpServerRemovedData;
  'mcp.server_connected': McpServerConnectedData;
  'mcp.server_disconnected': McpServerDisconnectedData;
  'mcp.tools_listed': McpToolsListedData;
  'skill.installed': SkillInstalledData;
  'skill.removed': SkillRemovedData;
  'skill.used': SkillUsedData;
}

// Provisional: tool.*, skill.used I'm not gonna write it.Agent 04 No. 5.3;
// mcp.*, skill.*Conjun No. 01 Section 2.3 is not listed, written optional.
const tool = { owner: '04', producers: ['runtime'], scope: [], corr: 'required' } as const;
const mcp = { owner: '04', producers: ['mcp'], scope: [], corr: 'optional' } as const;
const skills = { owner: '04', producers: ['skills'], scope: [], corr: 'optional' } as const;

export const TOOL_EVENTS = defineEvents<ToolEventData>({
  'tool.call_requested': { ...tool, payload: toolCallRequestedData, blobs: 'optional' },
  'tool.call_started': { ...tool, payload: toolCallStartedData, blobs: 'none' },
  'tool.output_delta': { ...tool, payload: toolOutputDeltaData, blobs: 'none', durable: false },
  'tool.call_finished': { ...tool, payload: toolCallFinishedData, blobs: 'required', volatile: ['durationMs'] },
  'tool.call_failed': { ...tool, payload: toolCallFailedData, blobs: 'none' },
  'tool.call_rejected': { ...tool, payload: toolCallRejectedData, blobs: 'none' },
  'tool.call_interrupted': { ...tool, payload: toolCallInterruptedData, blobs: 'none' },
  'mcp.server_configured': { ...mcp, payload: mcpServerConfiguredData, blobs: 'none' },
  'mcp.server_removed': { ...mcp, payload: mcpServerRemovedData, blobs: 'none' },
  'mcp.server_connected': { ...mcp, payload: mcpServerConnectedData, blobs: 'none' },
  'mcp.server_disconnected': { ...mcp, payload: mcpServerDisconnectedData, blobs: 'none' },
  'mcp.tools_listed': { ...mcp, payload: mcpToolsListedData, blobs: 'required' },
  'skill.installed': { ...skills, payload: skillInstalledData, blobs: 'none' },
  'skill.removed': { ...skills, payload: skillRemovedData, blobs: 'none' },
  'skill.used': { ...skills, producers: ['runtime'], payload: skillUsedData, blobs: 'none' },
});
