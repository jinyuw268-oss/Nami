// 辅助程序的传输、指令协议与动作日志（06b 第 2 至 4、7 节）：位置 sandbox 的 HelperClient（02 第 5.1 节）。
// HelperArgs<C>、HelperResult<C> 按 06b 第 4 节的表逐条对应；指令名全集 HelperCommand、握手里的 HelperCapabilities 在 protocol。
import type {
  AgentId, AppIdentity, EpochMs, HelperCapabilities, HelperCommand, LeaseId, PermissionKind, ToolCallId,
} from '@product/protocol';
import type { ElementProbe } from '../policy/probe.js';
import type { Modifier, Rect } from './desktop.js';

export interface HelperTransport {
  /** remote 预留给隔离桌面、云端设备。 */
  readonly kind: 'stdio' | 'loopback' | 'remote';
  /** 按路线拉起辅助程序（如需要）并建立连接。 */
  connect(): Promise<HelperConnection>;
}

export interface HelperConnection {
  /** 一行一条消息（06b 第 3 节）。 */
  send(line: string): void;
  lines(): AsyncIterable<string>;
  close(): Promise<void>;
  readonly closed: Promise<{ reason: 'exit' | 'crash' | 'protocol_error' | 'timeout' | 'service_stopping'; exitCode?: number }>;
}

export interface HelperClient {
  readonly state: 'down' | 'starting' | 'ready' | 'backoff' | 'failed';
  /** 握手结果（06b 第 3.2 节）。 */
  readonly info?: HelloResult;
  call<C extends HelperCommand>(cmd: C, args: HelperArgs<C>, opts?: { deadlineMs?: number; signal?: AbortSignal }): Promise<HelperResult<C>>;
  on(event: 'user_input' | 'permissions_changed', handler: (data: unknown) => void): () => void;
  /** 你在界面上点“重试”时。 */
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
  /** 给人看的英文短句，界面不直接显示。 */
  message: string;
  retryable: boolean;
  details?: object;
}

/** 06b 第 13.1 节：3.3 表第一列加钥匙串的五个码；11 的 FakeHelper 按这个全集注入。 */
export type HelperErrorCode =
  | 'bad_request' | 'unknown_command' | 'incompatible_protocol' | 'unsupported'
  | 'deadline_exceeded' | 'cancelled' | 'permission_missing'
  | 'no_lease' | 'lease_mismatch' | 'stale_epoch'
  | 'app_not_authorized' | 'occluded' | 'frontmost_mismatch' | 'focus_denied'
  | 'window_not_found' | 'window_changed' | 'window_minimized' | 'stale_capture'
  | 'elevated_target' | 'capture_blocked' | 'element_changed'
  | 'io_error' | 'internal' | 'helper_disconnected'
  /** 钥匙串指令的错误码（03 第 9.6 节），只在 03 D-09 的方案乙时用。 */
  | 'not_found' | 'denied' | 'interaction_required' | 'unavailable' | 'invalid_params';

export interface HelloArgs {
  /** 本机服务支持的协议版本范围，首版都是 1。 */
  protocol: { min: number; max: number };
  service: { version: string; instanceId: string };
  /** logDir = <数据目录>/helper。 */
  paths: { dataDir: string; stagingDir: string; logDir: string };
  /** 本产品自己的软件标识（平台清单 helper.selfAppIds）和进程号；这些窗口永不可操作。 */
  self: { appIds: string[]; pids: number[] };
}

export interface HelloResult {
  /** 双方都支持的最高版本。 */
  protocol: number;
  helper: { version: string; build: string };
  /** 只用于显示和记录。 */
  os: { name: string; version: string; arch: string };
  route: 'A' | 'A2' | 'B';
  /** 实现了的指令。 */
  commands: HelperCommand[];
  capabilities: HelperCapabilities;
  /** 同 perm.check 的结果。 */
  permissions: PermissionReport;
}

export type PermissionState = 'granted' | 'denied' | 'not_determined' | 'not_applicable';
export type PermissionReport = Record<PermissionKind, PermissionState>;

export interface WindowInfo {
  /** 辅助程序给的标识，窗口存在期间稳定。 */
  windowId: string;
  app: AppIdentity;
  pid: number;
  /** 未授权软件的标题由本机服务过滤，不给模型。 */
  title: string;
  frame: Rect;
  displayId: string;
  onScreen: boolean;
  minimized: boolean;
  focused: boolean;
}

export interface DisplayInfo { displayId: string; frame: Rect; pxPerPoint: number }

export interface CaptureResult {
  /** 之后的输入指令用它换算坐标。 */
  captureId: string;
  path: string; size: number; sha256: string;
  imageWidth: number; imageHeight: number;
  /** 截图那一刻窗口的位置和大小。 */
  windowFrame: Rect;
  /** 图像像素 / 点。 */
  pxPerPoint: number;
  at: EpochMs;
}

/** 每条输入指令都带的部分；toolCallId 只用于写日志，expectApp 是 AppIdentity.id。 */
export interface InputBase { leaseId: LeaseId; epoch: number; agentId: AgentId; toolCallId: ToolCallId; windowId: string; expectApp: string }
/** 某次截图里的像素坐标。 */
export interface ImagePoint { captureId: string; x: number; y: number }
/** logSeq：对应的日志行号（06b 第 7 节）。 */
export interface InputResult { sent: number; logSeq: number }
/** 05 复核时读到的控件摘要；发事件那一刻重读，不一致回 element_changed。 */
export interface Guard { digest: string }

type Button = 'left' | 'right' | 'middle';

/** 06b 第 4.2 至 4.8 节的表：每条指令的参数与结果。 */
export interface HelperCommandMap {
  'sys.hello': { args: HelloArgs; result: HelloResult };
  'sys.ping': { args: Record<string, never>; result: { at: EpochMs } };
  'sys.shutdown': { args: Record<string, never>; result: Record<string, never> };
  'perm.check': { args: { kinds?: PermissionKind[] }; result: PermissionReport };
  'perm.request': { args: { kind: PermissionKind }; result: { prompted: boolean } };
  'perm.open_settings': { args: { kind: PermissionKind }; result: { opened: boolean } };
  'win.list_apps': { args: Record<string, never>; result: { apps: { app: AppIdentity; pid: number; frontmost: boolean; hidden: boolean }[] } };
  /** windows 按从前到后的层次排序。 */
  'win.list_windows': {
    args: { appIds?: string[]; onScreenOnly?: boolean };
    result: { windows: WindowInfo[]; displays: DisplayInfo[]; frontmostAppId: string };
  };
  'win.focus': { args: { leaseId: LeaseId; epoch: number; windowId: string; expectApp: string }; result: { focused: boolean } };
  /** maxEdge 默认 1280，quality 默认 70；outPath 是本机服务给的暂存路径。 */
  'cap.window': {
    args: { windowId: string; expectApp: string; scope: 'window' | 'app'; maxEdge?: number; format?: 'jpeg' | 'png'; quality?: number; outPath: string };
    result: CaptureResult;
  };
  /** null 撤销。 */
  'in.lease': { args: { lease: { leaseId: LeaseId; agentId: AgentId; epoch: number; allowApps: AppIdentity[] } | null }; result: Record<string, never> };
  'in.fence': { args: { leaseId: LeaseId; epoch: number }; result: { discarded: number } };
  'in.click': { args: InputBase & { at: ImagePoint; button?: Button; count?: 1 | 2 | 3; modifiers?: Modifier[]; guard?: Guard }; result: InputResult };
  'in.drag': { args: InputBase & { from: ImagePoint; to: ImagePoint; button?: Button; durationMs?: number }; result: InputResult };
  /** 单位是行。 */
  'in.scroll': { args: InputBase & { at: ImagePoint; dx: number; dy: number }; result: InputResult };
  'in.key': { args: InputBase & { keys: string; guard?: Guard }; result: InputResult };
  'in.type': {
    args: InputBase & { text: string; method: 'keys' | 'paste'; verify?: boolean; guard?: Guard };
    result: InputResult & { verified: boolean | null };
  };
  'watch.user_input': { args: { enable: boolean; method?: 'tap' | 'idle' }; result: { method: 'tap' | 'idle' | 'none' } };
  'ui.element_at': { args: { windowId: string; expectApp: string; at: ImagePoint }; result: ElementProbe };
  'ui.focused': { args: { windowId: string; expectApp: string }; result: ElementProbe };
  /** 06b 第 4.9 节；quality 只对 jpeg，默认 70。阶段 2 经一次性子命令实现。 */
  'img.convert': {
    args: { inPath: string; outPath: string; format: 'png' | 'jpeg'; maxEdge?: number; quality?: number };
    result: { path: string; size: number; sha256: string; width: number; height: number };
  };
}

export type HelperArgs<C extends HelperCommand> = HelperCommandMap[C]['args'];
export type HelperResult<C extends HelperCommand> = HelperCommandMap[C]['result'];

/** 动作日志的一行（06b 第 7 节）；哈希链的算法见 06b 第 7 节。 */
export interface HelperLogLine {
  /** 文件内从 1 起。 */
  seq: number;
  ts: EpochMs;
  /** 上一行的 hash；文件第一行接上一个文件最后一行的 hash；整份日志的第一行为 ''。 */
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
    /** 带 guard 时；拒绝时 reason 为 element_changed。 */
    guardDigest?: string;
    events: number;
  };
}
