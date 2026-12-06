// Transfer of supporting programs, command protocols and action logs (06b Sections 2 to 4: Location sandbox It's...HelperClient (02 Section 5.1)
// HelperArgs<C>, HelperResult<C> Press 06b Section 4 table by article; full set of command names HelperCommand It's in the hand.HelperCapabilities Yes.protocol.
import type {
  AgentId, AppIdentity, EpochMs, HelperCapabilities, HelperCommand, LeaseId, PermissionKind, ToolCallId,
} from '@product/protocol';
import type { ElementProbe } from '../policy/probe.js';
import type { Modifier, Rect } from './desktop.js';

export interface HelperTransport {
  /** remote For quarantine desktops, cloud equipment.*/
  readonly kind: 'stdio' | 'loopback' | 'remote';
  /** Quick-track the auxiliary program.(If necessary)& Create Connections. */
  connect(): Promise<HelperConnection>;
}

export interface HelperConnection {
  /** One line of messages (singing)06b Section 3*/
  send(line: string): void;
  lines(): AsyncIterable<string>;
  close(): Promise<void>;
  readonly closed: Promise<{ reason: 'exit' | 'crash' | 'protocol_error' | 'timeout' | 'service_stopping'; exitCode?: number }>;
}

export interface HelperClient {
  readonly state: 'down' | 'starting' | 'ready' | 'backoff' | 'failed';
  /** Handshake Results (Presentation)06b Section 3.2.*/
  readonly info?: HelloResult;
  call<C extends HelperCommand>(cmd: C, args: HelperArgs<C>, opts?: { deadlineMs?: number; signal?: AbortSignal }): Promise<HelperResult<C>>;
  on(event: 'user_input' | 'permissions_changed', handler: (data: unknown) => void): () => void;
  /** You try again on the interface.*/
  restart(): Promise<void>;
}

export type HelperMessage =
  | { t: 'req'; id: number; cmd: HelperCommand; args: object; deadlineMs?: number }
  | { t: 'res'; id: number; ok: true; result: object }
  | { t: 'res'; id: number; ok: false; error: HelperError }
  | { t: 'cancel'; id: number }
  | { t: 'evt'; event: 'user_input' | 'permissions_changed' | 'protocol_error'; data: object; at: EpochMs };

export interface HelperError {
  code: HelperErrorCode;
  /** A short English sentence, not directly shown.*/
  message: string;
  retryable: boolean;
  details?: object;
}

/** 06b Section 13.1: 3.3 The first row of the table is accompanied by five codes of the key string; FakeHelper I'm gonna inject it with this whole set.*/
export type HelperErrorCode =
  | 'bad_request' | 'unknown_command' | 'incompatible_protocol' | 'unsupported'
  | 'deadline_exceeded' | 'cancelled' | 'permission_missing'
  | 'no_lease' | 'lease_mismatch' | 'stale_epoch'
  | 'app_not_authorized' | 'occluded' | 'frontmost_mismatch' | 'focus_denied'
  | 'window_not_found' | 'window_changed' | 'window_minimized' | 'stale_capture'
  | 'elevated_target' | 'capture_blocked' | 'element_changed'
  | 'io_error' | 'internal' | 'helper_disconnected'
  /** Error code for keyline command (03 Section 9.6), only 03 D-09 The plan is for the second time.*/
  | 'not_found' | 'denied' | 'interaction_required' | 'unavailable' | 'invalid_params';

export interface HelloArgs {
  /** The agreement is supported by this service, with the first version of the agreement:*/
  protocol: { min: number; max: number };
  service: { version: string; instanceId: string };
  /** logDir= < Data Directory > /helper. */
  paths: { dataDir: string; stagingDir: string; logDir: string };
  /** Software logo for the product (platform list)helper.selfAppIds) and process numbers; these windows will never be operational.*/
  self: { appIds: string[]; pids: number[] };
}

export interface HelloResult {
  /** The highest version of the story, supported by both sides.*/
  protocol: number;
  helper: { version: string; build: string };
  /** Only for display and recording.*/
  os: { name: string; version: string; arch: string };
  route: 'A' | 'A2' | 'B';
  /** The orders were fulfilled.*/
  commands: HelperCommand[];
  capabilities: HelperCapabilities;
  /** Same perm.check Results*/
  permissions: PermissionReport;
}

export type PermissionState = 'granted' | 'denied' | 'not_determined' | 'not_applicable';
export type PermissionReport = Record<PermissionKind, PermissionState>;

export interface WindowInfo {
  /** Subordinate program for identification, window stable for life.*/
  windowId: string;
  app: AppIdentity;
  pid: number;
  /** The unauthorised software titles are filtered by the machine service and no models are given.*/
  title: string;
  frame: Rect;
  displayId: string;
  onScreen: boolean;
  minimized: boolean;
  focused: boolean;
}

export interface DisplayInfo { displayId: string; frame: Rect; pxPerPoint: number }

export interface CaptureResult {
  /** And then the input instructions used it to convert the coordinates.*/
  captureId: string;
  path: string; size: number; sha256: string;
  imageWidth: number; imageHeight: number;
  /** Check the location and size of the window at that moment.*/
  windowFrame: Rect;
  /** Image pixels/ dots.*/
  pxPerPoint: number;
  at: EpochMs;
}

/** (a) The portion of each input instruction; toolCallId The blog is used only for post writing.expectApp Yes.AppIdentity.id. */
export interface InputBase { leaseId: LeaseId; epoch: number; agentId: AgentId; toolCallId: ToolCallId; windowId: string; expectApp: string }
/** The pixel coordinates from a single cut.*/
export interface ImagePoint { captureId: string; x: number; y: number }
/** logSeq: corresponding log line number (in %2)06b Section 7*/
export interface InputResult { sent: number; logSeq: number }
/** 05 Summary of controls read during review; reread at the moment of occurrence, inconsistent return element_changed. */
export interface Guard { digest: string }

type Button = 'left' | 'right' | 'middle';

/** 06b Table for sections 4.2 to 4.8: Parameters and results for each instruction*/
export interface HelperCommandMap {
  'sys.hello': { args: HelloArgs; result: HelloResult };
  'sys.ping': { args: Record<string, never>; result: { at: EpochMs } };
  'sys.shutdown': { args: Record<string, never>; result: Record<string, never> };
  'perm.check': { args: { kinds?: PermissionKind[] }; result: PermissionReport };
  'perm.request': { args: { kind: PermissionKind }; result: { prompted: boolean } };
  'perm.open_settings': { args: { kind: PermissionKind }; result: { opened: boolean } };
  'win.list_apps': { args: Record<string, never>; result: { apps: { app: AppIdentity; pid: number; frontmost: boolean; hidden: boolean }[] } };
  /** windows Sort it up from the past to the next level.*/
  'win.list_windows': {
    args: { appIds?: string[]; onScreenOnly?: boolean };
    result: { windows: WindowInfo[]; displays: DisplayInfo[]; frontmostAppId: string };
  };
  'win.focus': { args: { leaseId: LeaseId; epoch: number; windowId: string; expectApp: string }; result: { focused: boolean } };
  /** maxEdge Default 1280, quality Default 70; outPath It's the temporary path that this service has given.*/
  'cap.window': {
    args: { windowId: string; expectApp: string; scope: 'window' | 'app'; maxEdge?: number; format?: 'jpeg' | 'png'; quality?: number; outPath: string };
    result: CaptureResult;
  };
  /** null Undo it.*/
  'in.lease': { args: { lease: { leaseId: LeaseId; agentId: AgentId; epoch: number; allowApps: AppIdentity[] } | null }; result: Record<string, never> };
  'in.fence': { args: { leaseId: LeaseId; epoch: number }; result: { discarded: number } };
  'in.click': { args: InputBase & { at: ImagePoint; button?: Button; count?: 1 | 2 | 3; modifiers?: Modifier[]; guard?: Guard }; result: InputResult };
  'in.drag': { args: InputBase & { from: ImagePoint; to: ImagePoint; button?: Button; durationMs?: number }; result: InputResult };
  /** The unit is fine.*/
  'in.scroll': { args: InputBase & { at: ImagePoint; dx: number; dy: number }; result: InputResult };
  'in.key': { args: InputBase & { keys: string; guard?: Guard }; result: InputResult };
  'in.type': {
    args: InputBase & { text: string; method: 'keys' | 'paste'; verify?: boolean; guard?: Guard };
    result: InputResult & { verified: boolean | null };
  };
  'watch.user_input': { args: { enable: boolean; method?: 'tap' | 'idle' }; result: { method: 'tap' | 'idle' | 'none' } };
  'ui.element_at': { args: { windowId: string; expectApp: string; at: ImagePoint }; result: ElementProbe };
  'ui.focused': { args: { windowId: string; expectApp: string }; result: ElementProbe };
  /** 06b Section 4.9; quality Only jpeg, by default, stage 70.2 by one-time suborder.*/
  'img.convert': {
    args: { inPath: string; outPath: string; format: 'png' | 'jpeg'; maxEdge?: number; quality?: number };
    result: { path: string; size: number; sha256: string; width: number; height: number };
  };
}

export type HelperArgs<C extends HelperCommand> = HelperCommandMap[C]['args'];
export type HelperResult<C extends HelperCommand> = HelperCommandMap[C]['result'];

/** Line of the Action Log (in the action log)06b Section 7: See algorithic algorithms for the Hashi chain 06b Section 7*/
export interface HelperLogLine {
  /** File from 1.*/
  seq: number;
  ts: EpochMs;
  /** In the previous line hash;to the first line of the file and to the last line of the file hash;the whole log's first act'.*/
  prev: string;
  hash: string;
  kind: 'session' | 'lease' | 'fence' | 'input' | 'capture' | 'permission' | 'user_input';
  decision?: 'sent' | 'refused';
  reason?: HelperErrorCode;
  cmdId?: number;
  agentId?: AgentId; toolCallId?: ToolCallId; leaseId?: LeaseId; epoch?: number;
  target?: { appId: string; windowId: string; pid?: number };
  detail?: {
    type: 'click' | 'drag' | 'scroll' | 'key' | 'type';
    screenPoint?: { x: number; y: number };
    keys?: string;
    textLength?: number; textMac?: string;
    /** - Yeah.guard when;when rejecting reason Yes element_changed. */
    guardDigest?: string;
    events: number;
  };
}
