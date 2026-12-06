// computer、browser、desktop、helper、sandbox 五个领域的事件（01 第 3.8 节；完整数据归 06 第 10 节，声明在 06b 第 12 节，冲突时以 06b 为准）。
// 23 种类型全部归 06、由 exec 产生、来源性质 observed、要落盘；没有字段是 ModelText（06b 第 12 节：command、name 与 tool.call_requested.args 同等对待）。
// 类型照文档逐字段写，校验规则标注成同名接口，编译器核对一个方向，测试用完整样例核对另一个方向。
//
// 目录要素（01 第 3.8 节）：必填关联 agentId 的是 computer.session_started、computer.process_started、desktop.lease_*、desktop.app_blocked
// sandbox.denied 的 subject 为插件或 MCP 服务器时没有 Agent，不设必填；desktop.permission_missing 可带 scope.agentId、不必填（01 第 4.1 节）。
// corr：06b 第 12 节只说“由工具调用引起的，corr 填那次的 toolCallId”，没有哪一种必带，全部 'optional'（01 第 2.3 节）。
//
// 暂定（交接说明里逐条报给架构师）：
//   · 06b 第 12 节把 processId、denialId、blockId、observationId、serverId 写成 string；01 第 2.1 节的前缀表给了 prc、dny、blk、obs、mcp，这里照前缀表用标识校验。
// · HelperCommand：取 06b 第 4.1 节表里已定的指令（含阶段 2 起的 img.convert）；keychain.*（只在 03 D-09 选方案乙时实现，commands 里也不列）与 ui.tree（首版不做）不列。
//   · queuePosition、waitedMs、heldMs、lowLevelDiscarded、count 等数字文档没写范围，一律取非负整数；computer.session_started.epoch 文档写“恒为 1”，校验只要求正整数。
import { defineEvents } from '../catalog.js';
import { blobRef, type BlobRef, type EpochMs } from '../envelope.js';
import {
  id, pluginId, type AgentId, type ApprovalId, type ComputerSessionId, type Id, type LeaseId, type McpServerId, type PluginId, type ProcessId, type RunId, type ToolCallId,
} from '../ids.js';
import { array, boolean, integer, literal, named, object, oneOf, optional, string, union, type Schema } from '../schema.js';
import { permissionKind, type PermissionKind } from '../vocabulary.js';
import { appIdentity, computerId, epochMs, sandboxMode, sha256Hex, type AppIdentity, type ComputerId, type SandboxMode } from './shared.js';

const nonEmpty = string({ minLength: 1 });
const count = integer({ min: 0 });

// ---- 06 第 2.1、2.2、6.4 节与 06b 第 3.2 节的取值（事件数据用到的部分） ----

/** 一个可被操作的桌面；本机桌面固定为 'local'（06 第 2.1 节；01 第 2.1 节“写法 06 定”）。 */
export type DesktopId = string;
export const desktopId: Schema<DesktopId> = named('DesktopId', nonEmpty);
export type ComputerKind = 'local' | 'isolated' | 'cloud';
export const computerKind: Schema<ComputerKind> = named('ComputerKind', oneOf(['local', 'isolated', 'cloud']));
export type ComputerSessionKind = 'browser' | 'desktop';
export const computerSessionKind: Schema<ComputerSessionKind> = named('ComputerSessionKind', oneOf(['browser', 'desktop']));

export const SESSION_END_REASONS = ['agent', 'idle', 'user_closed', 'crashed', 'stopped', 'lease_lost', 'service_restart'] as const;
export type SessionEndReason = (typeof SESSION_END_REASONS)[number];
export const sessionEndReason: Schema<SessionEndReason> = named('SessionEndReason', oneOf(SESSION_END_REASONS));

/** 接管、你动了鼠标键盘、停止：作废等待中的动作的三种原因（06 第 2.2 节）。 */
export type PauseReason = 'takeover' | 'user_input' | 'stop';
export const pauseReason: Schema<PauseReason> = named('PauseReason', oneOf(['takeover', 'user_input', 'stop']));

export const LEASE_RELEASE_REASONS = ['done', 'idle', 'yield', 'stopped', 'cancelled', 'assignment_ended', 'error', 'service_restart'] as const;
export type LeaseReleaseReason = (typeof LEASE_RELEASE_REASONS)[number];
export const leaseReleaseReason: Schema<LeaseReleaseReason> = named('LeaseReleaseReason', oneOf(LEASE_RELEASE_REASONS));

/** 辅助程序的指令名（06b 第 4.1 节表）。 */
export const HELPER_COMMANDS = [
  'sys.hello', 'sys.ping', 'sys.shutdown', 'perm.check', 'perm.request', 'perm.open_settings', 'win.list_apps', 'win.list_windows', 'win.focus',
  'cap.window', 'in.lease', 'in.fence', 'in.click', 'in.drag', 'in.scroll', 'in.key', 'in.type', 'watch.user_input', 'ui.element_at', 'ui.focused',
  'img.convert',
] as const;
export type HelperCommand = (typeof HELPER_COMMANDS)[number];
export const helperCommand: Schema<HelperCommand> = named('HelperCommand', oneOf(HELPER_COMMANDS));

/** 辅助程序握手时报告的能力（06b 第 3.2 节）。 */
export interface HelperCapabilities {
  capture: { window: boolean; app: boolean; maxEdge: number };
  windows: { list: boolean; frontmost: boolean; hitTest: boolean };
  input: { click: boolean; drag: boolean; scroll: boolean; key: boolean; type: ('keys' | 'paste')[]; verifyText: boolean };
  appAuthorization: 'strong' | 'weak' | 'none';
  userInputWatch: ('tap' | 'idle')[];
  permissions: PermissionKind[];
}
export const helperCapabilities: Schema<HelperCapabilities> = named('HelperCapabilities', object({
  capture: object({ window: boolean(), app: boolean(), maxEdge: integer({ min: 1 }) }),
  windows: object({ list: boolean(), frontmost: boolean(), hitTest: boolean() }),
  input: object({
    click: boolean(), drag: boolean(), scroll: boolean(), key: boolean(), type: array(oneOf(['keys', 'paste'])), verifyText: boolean(),
  }),
  appAuthorization: oneOf(['strong', 'weak', 'none']),
  userInputWatch: array(oneOf(['tap', 'idle'])),
  permissions: array(permissionKind),
}));

// ---- computer.* ----

export interface ComputerSessionStartedData {
  computerSessionId: ComputerSessionId; agentId: AgentId;
  kind: ComputerSessionKind; provider: ComputerKind; computerId: ComputerId;
  profileId?: string;                                  // 浏览器
  desktopId?: DesktopId; leaseId?: LeaseId;            // 桌面
  browser?: { channel: string; version: string; headless: boolean };
  epoch: number;                                       // 恒为 1
}
export const computerSessionStartedData: Schema<ComputerSessionStartedData> = named('ComputerSessionStartedData', object({
  computerSessionId: id('cps'), agentId: id('agt'), kind: computerSessionKind, provider: computerKind, computerId,
  profileId: optional(nonEmpty), desktopId: optional(desktopId), leaseId: optional(id('lse')),
  browser: optional(object({ channel: nonEmpty, version: nonEmpty, headless: boolean() })),
  epoch: integer({ min: 1 }),
}));

export interface ComputerSessionEndedData { computerSessionId: ComputerSessionId; reason: SessionEndReason; detail?: string }
export const computerSessionEndedData: Schema<ComputerSessionEndedData> = named('ComputerSessionEndedData', object({
  computerSessionId: id('cps'), reason: sessionEndReason, detail: optional(string()),
}));

export interface ComputerKeyframeData {
  computerSessionId: ComputerSessionId; toolCallId?: ToolCallId; image: BlobRef;   // blobs: required
  phase: 'before' | 'after' | 'observe' | 'takeover_start' | 'takeover_end';
  epoch: number; width: number; height: number;
  url?: string; windowId?: string; observationId?: Id<'obs'>;
}
export const computerKeyframeData: Schema<ComputerKeyframeData> = named('ComputerKeyframeData', object({
  computerSessionId: id('cps'), toolCallId: optional(id('tcl')), image: blobRef,
  phase: oneOf(['before', 'after', 'observe', 'takeover_start', 'takeover_end']),
  epoch: integer({ min: 1 }), width: integer({ min: 1 }), height: integer({ min: 1 }),
  url: optional(string()), windowId: optional(nonEmpty), observationId: optional(id('obs')),
}));

export interface ComputerActionsVoidedData {
  computerSessionId: ComputerSessionId; epoch: number; reason: PauseReason;
  voidedToolCallIds: ToolCallId[]; lowLevelDiscarded: number;
}
export const computerActionsVoidedData: Schema<ComputerActionsVoidedData> = named('ComputerActionsVoidedData', object({
  computerSessionId: id('cps'), epoch: integer({ min: 1 }), reason: pauseReason, voidedToolCallIds: array(id('tcl')), lowLevelDiscarded: count,
}));

/** 后台进程启动；06 据 started/exited 推算 WorldState.processes（06 第 2.3 节）：running 起于本条、止于 process_exited。 */
export interface ComputerProcessStartedData {
  processId: ProcessId; agentId: AgentId; toolCallId: ToolCallId; runId: RunId; name: string; command: string;
  pid: number;                  // 目标进程的进程号，列进 volatile；06 推算 WorldState.processes（06 第 2.3 节）
  sandbox: SandboxMode;         // 这次运行进没进系统沙箱（06b 第 12 节）
}
export const computerProcessStartedData: Schema<ComputerProcessStartedData> = named('ComputerProcessStartedData', object({
  processId: id('prc'), agentId: id('agt'), toolCallId: id('tcl'), runId: id('run'), name: string(), command: string(), pid: integer({ min: 0 }),
  sandbox: sandboxMode,
}));

export interface ComputerProcessExitedData {
  processId: ProcessId; exitCode: number | null; signal: string | null;
  reason: 'exited' | 'stopped' | 'assignment_ended' | 'service_restart'; output?: BlobRef;   // stopped：Agent 的 cmd_stop 或停止流程
  leftovers?: { pid: number; command: string }[];   // 停止时查到的、只报告不结束的后代（06b 第 12 节）
  reaped?: number;                                  // 主进程退出后组里还活着、被一并结束的进程个数（06b 第 12 节）
}
export const computerProcessExitedData: Schema<ComputerProcessExitedData> = named('ComputerProcessExitedData', object({
  processId: id('prc'), exitCode: union(integer(), literal(null)), signal: union(string(), literal(null)),
  reason: oneOf(['exited', 'stopped', 'assignment_ended', 'service_restart']), output: optional(blobRef),
  leftovers: optional(array(object({ pid: integer({ min: 0 }), command: string() }))), reaped: optional(integer({ min: 0 })),
}));

// ---- browser.* ----

export interface BrowserPageLoadedData {
  computerSessionId: ComputerSessionId; url: string; title: string; tabId: string;
  toolCallId?: ToolCallId; byUser: boolean; httpStatus?: number;
}
export const browserPageLoadedData: Schema<BrowserPageLoadedData> = named('BrowserPageLoadedData', object({
  computerSessionId: id('cps'), url: nonEmpty, title: string(), tabId: nonEmpty, toolCallId: optional(id('tcl')), byUser: boolean(), httpStatus: optional(count),
}));

export interface BrowserRequestBlockedData {
  computerSessionId: ComputerSessionId; blockId: Id<'blk'>; url: string;
  reason: 'not_listed' | 'download' | 'undeclared_submit' | 'scheme' | 'popup' | 'product_address';   // product_address：05 PolicyView.productEndpoints 里的地址
  held: boolean; toolCallId?: ToolCallId;
  download?: { filename: string; mime?: string; size?: number };
}
export const browserRequestBlockedData: Schema<BrowserRequestBlockedData> = named('BrowserRequestBlockedData', object({
  computerSessionId: id('cps'), blockId: id('blk'), url: nonEmpty,
  reason: oneOf(['not_listed', 'download', 'undeclared_submit', 'scheme', 'popup', 'product_address']),
  held: boolean(), toolCallId: optional(id('tcl')),
  download: optional(object({ filename: nonEmpty, mime: optional(nonEmpty), size: optional(count) })),
}));

export interface BrowserRequestResolvedData {
  computerSessionId: ComputerSessionId; blockId: Id<'blk'>; outcome: 'allowed' | 'denied' | 'abandoned'; approvalId?: ApprovalId;
}
export const browserRequestResolvedData: Schema<BrowserRequestResolvedData> = named('BrowserRequestResolvedData', object({
  computerSessionId: id('cps'), blockId: id('blk'), outcome: oneOf(['allowed', 'denied', 'abandoned']), approvalId: optional(id('apr')),
}));

export interface BrowserDownloadCompletedData { computerSessionId: ComputerSessionId; blockId: Id<'blk'>; path: string; size: number; sha256: string }
export const browserDownloadCompletedData: Schema<BrowserDownloadCompletedData> = named('BrowserDownloadCompletedData', object({
  computerSessionId: id('cps'), blockId: id('blk'), path: nonEmpty, size: count, sha256: sha256Hex,
}));

// ---- desktop.* ----

export interface DesktopLeaseRequestedData { leaseId: LeaseId; agentId: AgentId; desktopId: DesktopId; toolCallId: ToolCallId; queuePosition: number }
export const desktopLeaseRequestedData: Schema<DesktopLeaseRequestedData> = named('DesktopLeaseRequestedData', object({
  leaseId: id('lse'), agentId: id('agt'), desktopId, toolCallId: id('tcl'), queuePosition: count,
}));

export interface DesktopLeaseGrantedData { leaseId: LeaseId; agentId: AgentId; desktopId: DesktopId; computerSessionId: ComputerSessionId; waitedMs: number }
export const desktopLeaseGrantedData: Schema<DesktopLeaseGrantedData> = named('DesktopLeaseGrantedData', object({
  leaseId: id('lse'), agentId: id('agt'), desktopId, computerSessionId: id('cps'), waitedMs: count,
}));

export interface DesktopLeaseReleasedData { leaseId: LeaseId; agentId: AgentId; desktopId: DesktopId; reason: LeaseReleaseReason; heldMs?: number }
export const desktopLeaseReleasedData: Schema<DesktopLeaseReleasedData> = named('DesktopLeaseReleasedData', object({
  leaseId: id('lse'), agentId: id('agt'), desktopId, reason: leaseReleaseReason, heldMs: optional(count),
}));

export interface DesktopPermissionMissingData {
  permission: PermissionKind; detectedBy: 'preflight' | 'capture_failed' | 'input_failed';
  toolCallId?: ToolCallId; howToFix: string;           // 平台清单里的说明与设置页地址
}
export const desktopPermissionMissingData: Schema<DesktopPermissionMissingData> = named('DesktopPermissionMissingData', object({
  permission: permissionKind, detectedBy: oneOf(['preflight', 'capture_failed', 'input_failed']), toolCallId: optional(id('tcl')), howToFix: string(),
}));

export interface DesktopPermissionRestoredData { permission: PermissionKind }
export const desktopPermissionRestoredData: Schema<DesktopPermissionRestoredData> = named('DesktopPermissionRestoredData', object({ permission: permissionKind }));

export interface DesktopAppBlockedData {
  agentId: AgentId; app: AppIdentity;
  reason: 'not_authorized' | 'occluded' | 'frontmost_mismatch' | 'elevated_target' | 'unknown_app';
  leaseId?: LeaseId; toolCallId?: ToolCallId; windowId?: string; helperLogSeq?: number;
}
export const desktopAppBlockedData: Schema<DesktopAppBlockedData> = named('DesktopAppBlockedData', object({
  agentId: id('agt'), app: appIdentity, reason: oneOf(['not_authorized', 'occluded', 'frontmost_mismatch', 'elevated_target', 'unknown_app']),
  leaseId: optional(id('lse')), toolCallId: optional(id('tcl')), windowId: optional(nonEmpty), helperLogSeq: optional(count),
}));

export interface DesktopUserInputDetectedData { leaseId: LeaseId; kind: 'mouse' | 'keyboard'; pauseApplied: boolean }
export const desktopUserInputDetectedData: Schema<DesktopUserInputDetectedData> = named('DesktopUserInputDetectedData', object({
  leaseId: id('lse'), kind: oneOf(['mouse', 'keyboard']), pauseApplied: boolean(),
}));

// ---- helper.* ----

export interface HelperConnectedData {
  version: string; protocolVersion: number; commands: HelperCommand[];
  transport: 'stdio' | 'loopback' | 'remote'; route: 'A' | 'A2' | 'B';
  os: { name: string; version: string; arch: string }; capabilities: HelperCapabilities;
  listenPort?: number;          // 传输为 loopback 时有；列进 volatile。06 推算成 helperListenPort，05 拼进 productEndpoints
}
export const helperConnectedData: Schema<HelperConnectedData> = named('HelperConnectedData', object({
  version: nonEmpty, protocolVersion: integer({ min: 1 }), commands: array(helperCommand),
  transport: oneOf(['stdio', 'loopback', 'remote']), route: oneOf(['A', 'A2', 'B']),
  os: object({ name: nonEmpty, version: nonEmpty, arch: nonEmpty }), capabilities: helperCapabilities,
  listenPort: optional(integer({ min: 1, max: 65535 })),
}));

export interface HelperDisconnectedData {
  reason: 'exit' | 'crash' | 'protocol_error' | 'timeout' | 'service_stopping';
  exitCode?: number; willRestart: boolean; restartInMs?: number;
}
export const helperDisconnectedData: Schema<HelperDisconnectedData> = named('HelperDisconnectedData', object({
  reason: oneOf(['exit', 'crash', 'protocol_error', 'timeout', 'service_stopping']), exitCode: optional(integer()), willRestart: boolean(), restartInMs: optional(count),
}));

/** 回环连接的相互认证失败（06b 第 2.3 节）。同一来源同一分钟内合并成一条。 */
export interface HelperAuthRejectedData {
  transport: 'loopback' | 'remote';
  stage: 'malformed' | 'helper_proof' | 'peer_closed' | 'timeout';
  count: number;                                       // 这一分钟内的次数
  firstAt: EpochMs;
}
export const helperAuthRejectedData: Schema<HelperAuthRejectedData> = named('HelperAuthRejectedData', object({
  transport: oneOf(['loopback', 'remote']), stage: oneOf(['malformed', 'helper_proof', 'peer_closed', 'timeout']), count: integer({ min: 1 }), firstAt: epochMs,
}));

// ---- sandbox.* ----

/** 系统沙箱或过滤代理拦下一个动作（阶段 1 验收 1-6 查它）。detectedBy 三档来源见 06 第 4.4 节。 */
export interface SandboxDeniedData {
  denialId: Id<'dny'>; runId?: RunId;
  subject:
    | { kind: 'tool_call'; toolCallId: ToolCallId; agentId: AgentId }
    | { kind: 'fs_worker'; agentId: AgentId; toolCallId?: ToolCallId }
    | { kind: 'plugin'; pluginId: PluginId }
    | { kind: 'mcp_server'; serverId: McpServerId };
  op: 'read' | 'write' | 'net' | 'exec';
  target: string;                                      // 路径，或“主机:端口”，找不出时为 'unknown'
  resolved?: string;                                   // 05：op 为 net、代理挂起时，代理解析到的地址
  detectedBy: 'os_report' | 'exit_status' | 'proxy';
  held: boolean;
  late?: boolean;                                      // 命令结束后才由 sandbox-watch 收到的，不进那次工具结果（06 第 4.4 节）
  denyReadEntry?: string;                              // 被拦的读命中了设置 exec.denyRead 的哪一条，照设置里写的原样；没命中就没有（06 第 4.4 节）
}
export const sandboxDeniedData: Schema<SandboxDeniedData> = named('SandboxDeniedData', object({
  denialId: id('dny'), runId: optional(id('run')),
  subject: union(
    object({ kind: literal('tool_call'), toolCallId: id('tcl'), agentId: id('agt') }),
    object({ kind: literal('fs_worker'), agentId: id('agt'), toolCallId: optional(id('tcl')) }),
    object({ kind: literal('plugin'), pluginId }),
    object({ kind: literal('mcp_server'), serverId: id('mcp') }),
  ),
  op: oneOf(['read', 'write', 'net', 'exec']), target: nonEmpty, resolved: optional(nonEmpty),
  detectedBy: oneOf(['os_report', 'exit_status', 'proxy']), held: boolean(), late: optional(boolean()), denyReadEntry: optional(nonEmpty),
}));

export interface SandboxDenialResolvedData { denialId: Id<'dny'>; outcome: 'allowed' | 'denied' | 'abandoned'; approvalId?: ApprovalId }
export const sandboxDenialResolvedData: Schema<SandboxDenialResolvedData> = named('SandboxDenialResolvedData', object({
  denialId: id('dny'), outcome: oneOf(['allowed', 'denied', 'abandoned']), approvalId: optional(id('apr')),
}));

export interface SandboxScratchClearedData { agentId: AgentId; bytes: number }   // 你清空了草稿区（06 第 4.2 节 ScratchAdmin.clear）
export const sandboxScratchClearedData: Schema<SandboxScratchClearedData> = named('SandboxScratchClearedData', object({ agentId: id('agt'), bytes: count }));

// ---- 目录 ----

export interface ExecEventData {
  'computer.session_started': ComputerSessionStartedData;
  'computer.session_ended': ComputerSessionEndedData;
  'computer.keyframe': ComputerKeyframeData;
  'computer.actions_voided': ComputerActionsVoidedData;
  'computer.process_started': ComputerProcessStartedData;
  'computer.process_exited': ComputerProcessExitedData;
  'browser.page_loaded': BrowserPageLoadedData;
  'browser.request_blocked': BrowserRequestBlockedData;
  'browser.request_resolved': BrowserRequestResolvedData;
  'browser.download_completed': BrowserDownloadCompletedData;
  'desktop.lease_requested': DesktopLeaseRequestedData;
  'desktop.lease_granted': DesktopLeaseGrantedData;
  'desktop.lease_released': DesktopLeaseReleasedData;
  'desktop.permission_missing': DesktopPermissionMissingData;
  'desktop.permission_restored': DesktopPermissionRestoredData;
  'desktop.app_blocked': DesktopAppBlockedData;
  'desktop.user_input_detected': DesktopUserInputDetectedData;
  'helper.connected': HelperConnectedData;
  'helper.disconnected': HelperDisconnectedData;
  'helper.auth_rejected': HelperAuthRejectedData;
  'sandbox.denied': SandboxDeniedData;
  'sandbox.denial_resolved': SandboxDenialResolvedData;
  'sandbox.scratch_cleared': SandboxScratchClearedData;
}

const AGENT = ['agentId'] as const;

export const EXEC_EVENTS = defineEvents<ExecEventData>({
  'computer.session_started': { owner: '06', producers: ['exec'], scope: AGENT, corr: 'optional', payload: computerSessionStartedData, blobs: 'none' },
  'computer.session_ended': { owner: '06', producers: ['exec'], scope: [], corr: 'optional', payload: computerSessionEndedData, blobs: 'none' },
  'computer.keyframe': { owner: '06', producers: ['exec'], scope: [], corr: 'optional', payload: computerKeyframeData, blobs: 'required' },
  'computer.actions_voided': { owner: '06', producers: ['exec'], scope: [], corr: 'optional', payload: computerActionsVoidedData, blobs: 'none' },
  'computer.process_started': {
    owner: '06', producers: ['exec'], scope: AGENT, corr: 'optional', payload: computerProcessStartedData, blobs: 'none', volatile: ['pid'],
  },
  'computer.process_exited': { owner: '06', producers: ['exec'], scope: [], corr: 'optional', payload: computerProcessExitedData, blobs: 'optional' },
  'browser.page_loaded': { owner: '06', producers: ['exec'], scope: [], corr: 'optional', payload: browserPageLoadedData, blobs: 'none' },
  'browser.request_blocked': { owner: '06', producers: ['exec'], scope: [], corr: 'optional', payload: browserRequestBlockedData, blobs: 'none' },
  'browser.request_resolved': { owner: '06', producers: ['exec'], scope: [], corr: 'optional', payload: browserRequestResolvedData, blobs: 'none' },
  'browser.download_completed': { owner: '06', producers: ['exec'], scope: [], corr: 'optional', payload: browserDownloadCompletedData, blobs: 'none' },
  'desktop.lease_requested': { owner: '06', producers: ['exec'], scope: AGENT, corr: 'optional', payload: desktopLeaseRequestedData, blobs: 'none' },
  'desktop.lease_granted': { owner: '06', producers: ['exec'], scope: AGENT, corr: 'optional', payload: desktopLeaseGrantedData, blobs: 'none' },
  'desktop.lease_released': { owner: '06', producers: ['exec'], scope: AGENT, corr: 'optional', payload: desktopLeaseReleasedData, blobs: 'none' },
  'desktop.permission_missing': { owner: '06', producers: ['exec'], scope: [], corr: 'optional', payload: desktopPermissionMissingData, blobs: 'none' },
  'desktop.permission_restored': { owner: '06', producers: ['exec'], scope: [], corr: 'optional', payload: desktopPermissionRestoredData, blobs: 'none' },
  'desktop.app_blocked': { owner: '06', producers: ['exec'], scope: AGENT, corr: 'optional', payload: desktopAppBlockedData, blobs: 'none' },
  'desktop.user_input_detected': { owner: '06', producers: ['exec'], scope: [], corr: 'optional', payload: desktopUserInputDetectedData, blobs: 'none' },
  'helper.connected': { owner: '06', producers: ['exec'], scope: [], corr: 'optional', payload: helperConnectedData, blobs: 'none', volatile: ['listenPort'] },
  'helper.disconnected': { owner: '06', producers: ['exec'], scope: [], corr: 'optional', payload: helperDisconnectedData, blobs: 'none' },
  'helper.auth_rejected': { owner: '06', producers: ['exec'], scope: [], corr: 'optional', payload: helperAuthRejectedData, blobs: 'none' },
  'sandbox.denied': { owner: '06', producers: ['exec'], scope: [], corr: 'optional', payload: sandboxDeniedData, blobs: 'none' },
  'sandbox.denial_resolved': { owner: '06', producers: ['exec'], scope: [], corr: 'optional', payload: sandboxDenialResolvedData, blobs: 'none' },
  'sandbox.scratch_cleared': { owner: '06', producers: ['exec'], scope: [], corr: 'optional', payload: sandboxScratchClearedData, blobs: 'none' },
});
