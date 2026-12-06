// computer, browser, desktop, helper, sandbox Events in five areas (01 Section 3.8; complete data in 06 Section 10, Statement 06b Section 12, in case of conflict 06b I'm sure I'll be fine.
// 23 All types to 06, by exec Generating, source nature observed, to drop the disc; no fields are ModelText (06b Section 12: command, name and tool.call_requested.args Equal treatment)
// Type by field of document, check rules are marked as an interface with the same name, compiler checks one direction, test the other with a full sample.
//
// Catalogue element (01 Section 3.8): mandatory association agentId Yes.computer.session_started, computer.process_started, desktop.lease_*, desktop.app_blocked
// sandbox.denied It's...subject is a plugin or MCP Not on the server.Agent, which shall not be filled in, desktop.permission_missing- Yeah, I can.scope.agentId, do not have to fill (Section 4.1. )
// corr: 06b Section 12 just says, "The tools are called, corr Fill out that one.toolCallId"No one has to be taken, all of them."optional'(01 Section 2.3.)...
//
// Provisional (report to architect by article in handover note):
//    06b Section 12 processId, denialId, blockId, observationId, serverId Written string;01 Section 2.1 prefixed to prc, dny, blk, obs, mcp Here, check the prefix with the logo.
//  HelperCommand: Take 06b 4.1. Instructions already in the Schedule (including phase 2 img.convert); keychain.* (only 03)D-09 The first step is to make it possible for the government to take action.commands♪ And I don't want to be in ♪ui.tree (first edition not) No.
//    queuePosition, waitedMs, heldMs, lowLevelDiscarded, count When a digital document is not written in range, the non-negative integer is taken; computer.session_started.epoch Document writing "consistent with one" and verification only requires positive integers.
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

// - 06 Section 2.1, 2.2, 6.4 and 06b Section 3.2 extracts (part of event data used) -

/** An actionable desktop; the desktop of this machine is fixed to 'local'(06 Section 2.1;01 Section 2.1 "Form 06 Dec. " )*/
export type DesktopId = string;
export const desktopId: Schema<DesktopId> = named('DesktopId', nonEmpty);
export type ComputerKind = 'local' | 'isolated' | 'cloud';
export const computerKind: Schema<ComputerKind> = named('ComputerKind', oneOf(['local', 'isolated', 'cloud']));
export type ComputerSessionKind = 'browser' | 'desktop';
export const computerSessionKind: Schema<ComputerSessionKind> = named('ComputerSessionKind', oneOf(['browser', 'desktop']));

export const SESSION_END_REASONS = ['agent', 'idle', 'user_closed', 'crashed', 'stopped', 'lease_lost', 'service_restart'] as const;
export type SessionEndReason = (typeof SESSION_END_REASONS)[number];
export const sessionEndReason: Schema<SessionEndReason> = named('SessionEndReason', oneOf(SESSION_END_REASONS));

/** Take over, you move the mouse keyboard, stop: three reasons for the action that is pending (06 Section 2.2).*/
export type PauseReason = 'takeover' | 'user_input' | 'stop';
export const pauseReason: Schema<PauseReason> = named('PauseReason', oneOf(['takeover', 'user_input', 'stop']));

export const LEASE_RELEASE_REASONS = ['done', 'idle', 'yield', 'stopped', 'cancelled', 'assignment_ended', 'error', 'service_restart'] as const;
export type LeaseReleaseReason = (typeof LEASE_RELEASE_REASONS)[number];
export const leaseReleaseReason: Schema<LeaseReleaseReason> = named('LeaseReleaseReason', oneOf(LEASE_RELEASE_REASONS));

/** Command name of the secondary program (in %2)06b Section 4.1 Table)*/
export const HELPER_COMMANDS = [
  'sys.hello', 'sys.ping', 'sys.shutdown', 'perm.check', 'perm.request', 'perm.open_settings', 'win.list_apps', 'win.list_windows', 'win.focus',
  'cap.window', 'in.lease', 'in.fence', 'in.click', 'in.drag', 'in.scroll', 'in.key', 'in.type', 'watch.user_input', 'ui.element_at', 'ui.focused',
  'img.convert',
] as const;
export type HelperCommand = (typeof HELPER_COMMANDS)[number];
export const helperCommand: Schema<HelperCommand> = named('HelperCommand', oneOf(HELPER_COMMANDS));

/** Capacity to report when handshakes are conducted (in the case of supplementary procedures)06b Section 3.2.*/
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
  profileId?: string;                                  // Browser
  desktopId?: DesktopId; leaseId?: LeaseId;            // Desktop
  browser?: { channel: string; version: string; headless: boolean };
  epoch: number;                                       // Constant to 1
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

/** Backstage process initiated;06 started/exited Extrapolation WorldState.processes (06 Section 2.3): running Start with this Article and end with process_exited. */
export interface ComputerProcessStartedData {
  processId: ProcessId; agentId: AgentId; toolCallId: ToolCallId; runId: RunId; name: string; command: string;
  pid: number;                  // Process number of the target process, in volatile;06 extrapolation WorldState.processes (06 Section 2.3)
  sandbox: SandboxMode;         // This time, it's not in the sandbox.06b Section 12)
}
export const computerProcessStartedData: Schema<ComputerProcessStartedData> = named('ComputerProcessStartedData', object({
  processId: id('prc'), agentId: id('agt'), toolCallId: id('tcl'), runId: id('run'), name: string(), command: string(), pid: integer({ min: 0 }),
  sandbox: sandboxMode,
}));

export interface ComputerProcessExitedData {
  processId: ProcessId; exitCode: number | null; signal: string | null;
  reason: 'exited' | 'stopped' | 'assignment_ended' | 'service_restart'; output?: BlobRef;   // stopped: Agent It's...cmd_stop Or stop the process.
  leftovers?: { pid: number; command: string }[];   // Only descendants of the non-concluded report were found at the time of the suspension (see table 2).06b Section 12)
  reaped?: number;                                  // Number of processes that are still alive and that are completed together after the main process has been withdrawn (%)06b Section 12)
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
  reason: 'not_listed' | 'download' | 'undeclared_submit' | 'scheme' | 'popup' | 'product_address';   // product_address:05 PolicyView.productEndpoints Address in the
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
  toolCallId?: ToolCallId; howToFix: string;           // Description and settings in the Platform List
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
  listenPort?: number;          // Transfer to loopback occasional;inscription volatile 6.06 Calculated helperListenPort,05 Spell productEndpoints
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

/** Mutual authentication of loop links failed (in thousands of years)06b Section 2.3. The same source is merged into one article within the same minute.*/
export interface HelperAuthRejectedData {
  transport: 'loopback' | 'remote';
  stage: 'malformed' | 'helper_proof' | 'peer_closed' | 'timeout';
  count: number;                                       // Number of times in this minute
  firstAt: EpochMs;
}
export const helperAuthRejectedData: Schema<HelperAuthRejectedData> = named('HelperAuthRejectedData', object({
  transport: oneOf(['loopback', 'remote']), stage: oneOf(['malformed', 'helper_proof', 'peer_closed', 'timeout']), count: integer({ min: 1 }), firstAt: epochMs,
}));

// ---- sandbox.* ----

/** The next action is blocked by the system sandbox or filter agent (phase 1 acceptance 1-6 check it).detectedBy See section 4.4 for third tranche source 06.*/
export interface SandboxDeniedData {
  denialId: Id<'dny'>; runId?: RunId;
  subject:
    | { kind: 'tool_call'; toolCallId: ToolCallId; agentId: AgentId }
    | { kind: 'fs_worker'; agentId: AgentId; toolCallId?: ToolCallId }
    | { kind: 'plugin'; pluginId: PluginId }
    | { kind: 'mcp_server'; serverId: McpServerId };
  op: 'read' | 'write' | 'net' | 'exec';
  target: string;                                      // Path, or "Maximity: Port", if not found unknown'
  resolved?: string;                                   // 05: op Yes net, the proxy hangs up, the proxy understands the address
  detectedBy: 'os_report' | 'exit_status' | 'proxy';
  held: boolean;
  late?: boolean;                                      // After the command is over sandbox-watch Received, not in the results of that tool (06 Section 4.4)
  denyReadEntry?: string;                              // The stopper's got a setup.exec.denyRead Which one, as written in the settings; missed (06 Section 4.4)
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

export interface SandboxScratchClearedData { agentId: AgentId; bytes: number }   // You cleared the draft area.ScratchAdmin.clear)
export const sandboxScratchClearedData: Schema<SandboxScratchClearedData> = named('SandboxScratchClearedData', object({ agentId: id('agt'), bytes: count }));

// Contents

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
