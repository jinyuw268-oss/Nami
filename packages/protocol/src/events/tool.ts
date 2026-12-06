// tool、mcp、skill 三个领域的事件（01 第 3.6 节；完整数据归 04 第 5.2、5.7、8.2、8.4、9、11 节）。全部是 observed（04 第 5.7 节）。
// 一次工具调用的事件 corr 用 toolCallId（01 第 2.3 节）。本文件单向引用 policy.ts 的 PermissionChange，policy.ts 不引用这里。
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
// 03 第 2.1 节第 4 条的工具名写法；MCP 与第三方插件工具的对外名映射成它（04 第 5.1、8.3 节）。
const exposedName = string({ pattern: /^[a-z][a-z0-9_]{0,63}$/ });

/** 工具从参数算出的事实（04 第 5.2 节），交给 05 归类、判定。 */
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
  plugin?: { providerId: string; tool: string };   // 第三方插件的工具：tool 是原名，只读按（providerId，tool）认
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

// ---- tool.*（04 第 5.7 节） ----

// 认不出的工具名（04 第 5.7 节）：照常写，providerId、providerTrust 都不写，category 为 unknown，facts 为空对象；tool 只要求非空（模型给的名字不一定合 03 的写法）。
export interface ToolCallRequestedData {
  toolCallId: ToolCallId; agentId: AgentId; modelCallId: ModelCallId;
  tool: string; category: ActionCategory; args: unknown; summary: string;
  batchIndex: number; batchSize: number;
  providerId?: string; layer?: Layer; readOnly: boolean;
  providerTrust?: TrustLevel;
  facts: ToolCallFacts | Record<string, never>;
  argsHash: string;
  retryOf?: ToolCallId;
  declaredEffect?: DeclaredEffect;     // 模型在参数里自报的作用，单列出来供派发判定对照（05 第 4.1 节）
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

/** sandbox：只有实现了 Tool.boundary 的工具（经执行环境起进程的命令和文件工具）才写，这次运行进没进系统沙箱（04 第 5.7 节）。 */
export interface ToolCallStartedData {
  toolCallId: ToolCallId; computerSessionId?: ComputerSessionId; summary: string; leaseId?: LeaseId; sandbox?: SandboxMode;
}
export const toolCallStartedData: Schema<ToolCallStartedData> = object({
  toolCallId: id('tcl'), computerSessionId: optional(id('cps')), summary: string(), leaseId: optional(id('lse')), sandbox: optional(sandboxMode),
});

// offset：这一路输出此前已收到的字符数，按 UTF-16 码元，从 0 起，同 model.output_delta（01 第 3.6 节）。
export interface ToolOutputDeltaData { toolCallId: ToolCallId; stream: 'stdout' | 'stderr'; offset: number; text: string }
export const toolOutputDeltaData: Schema<ToolOutputDeltaData> = object({
  toolCallId: id('tcl'), stream: oneOf(['stdout', 'stderr']), offset: integer({ min: 0 }), text: string(),
});

/** 前台命令的残留进程（04 第 5.7 节）：只有经执行环境运行命令的工具写，reaped 为 0、leftovers 为空时不写；结束与失败两种事件写法相同。 */
export interface ReapedLeftovers {
  reaped?: number;                                  // 主进程退出后一并结束的残留进程个数（06 第 4.5 节第 3a 步）
  leftovers?: { pid: number; command: string }[];   // 跑出进程组、只报告不结束的后代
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

/** 管线自己的错误种类（04 第 5.7 节）。 */
export const PIPELINE_ERROR_KINDS = [
  'invalid_args', 'unknown_tool', 'timeout', 'cancelled', 'computer_unavailable', 'mcp_error', 'exception', 'policy_held', 'secret_in_args',
] as const;
export type PipelineErrorKind = (typeof PIPELINE_ERROR_KINDS)[number];
export const pipelineErrorKind: Schema<PipelineErrorKind> = named('PipelineErrorKind', oneOf(PIPELINE_ERROR_KINDS));
/** 工具提供者声明的错误种类（04 第 5.7 节）：各工具提供者在自己的章列出取值，这里只要求非空。 */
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
// 04 第 5.7 节：kind 为 policy_held 时 approvalId 必填、outcome 为 not_done。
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
  by: 'policy' | 'user' | 'takeover' | 'stop' | 'skipped' | 'paused' | 'handover' | 'interrupted';   // 没有 timeout；interrupted：重启时已请求、还没开始的（含等批准的）
  approvalId?: ApprovalId; handover?: 'user_done' | 'user_declined';
}
// 04 第 5.3 节第 3 步：交给你本人的写明你做完了没有。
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

// ---- mcp.*（04 第 8.2、8.4 节） ----

// 暂定：secretSlot 是 03 第 8 节的 SecretSlot，shared.ts 里还没有，这里只要求非空字符串。
const secretRef = object({ secretSlot: nonEmpty });
const valueOrSecret = union(string(), secretRef);

/** MCP 服务器配置（04 第 8.2 节）：不含密钥值，只有密钥位；不进系统沙箱，没有 sandbox 一项，configHash 只算 transport。 */
export interface McpServerConfig {
  serverId: McpServerId;
  name: string;
  transport:
    | { kind: 'stdio'; command: string; args: string[]; cwd: 'workspace' | string; env: Record<string, string | { secretSlot: string }> }
    | { kind: 'http'; url: string; headers: Record<string, string | { secretSlot: string }> };
  readOnlyTools: { tool: string }[];   // 按（这个服务器，工具原名）认，不绑工具描述（04 第 8.2 节）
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

// ---- skill.*（04 第 9 节） ----

// 暂定：01 第 3.6 节只写了 source 这个字段名，04 第 9 节没定它的写法；先写成非空字符串（如来源 SkillSource 的 id：installed）。
export interface SkillInstalledData { skillId: SkillId; source: string }
export const skillInstalledData: Schema<SkillInstalledData> = object({ skillId, source: nonEmpty });
export interface SkillRemovedData { skillId: SkillId; source: string }
export const skillRemovedData: Schema<SkillRemovedData> = object({ skillId, source: nonEmpty });

export interface SkillUsedData { agentId: AgentId; skillId: SkillId; modelCallId: ModelCallId; via: 'use_skill' }
export const skillUsedData: Schema<SkillUsedData> = object({ agentId: id('agt'), skillId, modelCallId: id('mdl'), via: literal('use_skill') });

// ---- 目录 ----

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

// 暂定：tool.*、skill.used 的必填关联 01、04 都没写（管线的上下文总有 Agent、委派、根任务，04 第 5.3 节），先不设；
// mcp.*、skill.* 的关联号 01 第 2.3 节没列，写 optional。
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
