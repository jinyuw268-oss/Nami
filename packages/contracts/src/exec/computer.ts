// Computer-to-computer session (06 Section 2: Extension point "Computer" (02 Section 5.1)computer The first edition is closed. The three devices are different from "whatever side to side" and "how to link"
// Agent Run time and tools recognize this interface only. The extrapolation of the session status is projection (06 Section 2.3 )
import type {
  AgentId, ComputerId, ComputerKind, ComputerSessionId, ComputerSessionKind, DeclaredEffect, DesktopId, LeaseId, PauseReason, PlatformManifest, PluginId,
  SessionEndReason, ToolCallId,
} from '@product/protocol';
import type { BrowserCapability } from './browser.js';
import type { DesktopCapability } from './desktop.js';
import type { FsCapability } from './fs.js';

export interface ComputerProvider {
  readonly kind: ComputerKind;
  list(): ComputerDescriptor[];
  open(id: ComputerId): Promise<Computer>;
}

export interface ComputerDescriptor {
  id: ComputerId;
  /** For example: builtin.exec. */
  provider: PluginId;
  kind: ComputerKind;
  /** The interface shows, for example, "this one."Mac". */
  label: string;
  capabilities: { fs: boolean; browser: boolean; desktop: boolean };
  environment: ComputerEnvironment;
}

/** Environmental description for models and interfaces, taken from the Platform list (Platform)06b Section 9. Only for displaying and writing tips, the code cannot be by branch.*/
export interface ComputerEnvironment {
  /** Like what?"macOS 26". */
  osDisplayName: string;
  /** Section 2.1 has three withdrawals, and the third one is: Windows from the list of platforms shell.kind- Yeah, sure.P1-19-1 We'll fill it up.*/
  shell: { kind: PlatformManifest['shell']['kind']; displayName: string };
  /** The shortcut key is used frequently (copy, save) which embellishment key is used.*/
  shortcutModifier: 'Meta' | 'Control';
}

export interface Computer {
  readonly descriptor: ComputerDescriptor;
  /** First tier (06 Section 3)*/
  readonly fs?: FsCapability;
  /** Second floor (06 Section 5)*/
  readonly browser?: BrowserCapability;
  /** Third floor (06 Section 6).*/
  readonly desktop?: DesktopCapability;
  health(): Promise<ComputerHealth>;
}

export interface ComputerHealth {
  fs: 'ok' | { unavailable: string };
  browser: 'ok' | { unavailable: 'chrome_not_found' | 'launch_failed'; detail: string };
  desktop: 'ok' | { unavailable: 'helper_down' | 'permission_missing' | 'unsupported'; detail: string };
}

export interface ComputerSession {
  readonly id: ComputerSessionId;
  readonly kind: ComputerSessionKind;
  readonly agentId: AgentId;
  readonly computerId: ComputerId;
  /** Only desktop operations sessions.*/
  readonly desktopId?: DesktopId;
  /** Only desktop operations sessions.*/
  readonly leaseId?: LeaseId;
  /** Action Era (06 § 7) from 1.*/
  readonly epoch: number;
  readonly state: 'active' | 'paused' | 'needs_observe' | 'ended';
  /** Take over, you move the mouse keyboard, stop: the Era plus one, the movement that's in the pipeline.*/
  pause(reason: PauseReason): Promise<VoidReport>;
  /** Return: Entry needs_observe Until the next observation is complete.*/
  resume(): void;
  close(reason: SessionEndReason): Promise<void>;
}

export interface VoidReport { epoch: number; voidedToolCallIds: ToolCallId[]; lowLevelDiscarded: number }

export interface ActionContext { toolCallId: ToolCallId; epoch: number; declaredEffect?: DeclaredEffect }

/** interface forwarded input; from 08 computer.input The requested body uses this type. The coordinates are pixels from real-time images.*/
export type ForwardedInput =
  | { kind: 'mouse'; type: 'move' | 'down' | 'up' | 'wheel'; x: number; y: number; button?: 'left' | 'right' | 'middle'; dx?: number; dy?: number }
  | { kind: 'key'; type: 'down' | 'up'; key: string; code: string; modifiers: string[] }
  | { kind: 'ime'; type: 'update' | 'commit'; text: string };

/** Tool error code for 06 (06b Section 13.1 as 04 ToolErrorCode Write tool.call_failed.error.kind. */
export type ExecToolErrorCode =
  /** First tier; documentation tools and FsOpResult It's...error Same.*/
  | 'not_found' | 'conflict' | 'not_unique' | 'too_large' | 'binary' | 'denied_by_sandbox' | 'io_error'
  /** The environment variable or command line contains an token issued by the product itself, not activated.*/
  | 'secret_in_env'
  /** Packaging process setupError; agent port pool full.*/
  | 'sandbox_setup_failed'
  /** (a) The "started" mark, with no outcome document: the target may have been operational and the results unknown; tool.call_failed- Yeah.started: true, outcome: 'unknown'06 Section 4.5 step 5*/
  | 'sandbox_wrapper_lost'
  /** Provisional: each Agent Up to 3 back-office processes (06 Section 3.4) full cmd_start Back it up; not in the whole 13.1 episode.*/
  | 'process_limit'
  /** Second floor.*/
  | 'chrome_not_found' | 'browser_closed' | 'stale_ref'
  /** Take over and share the era.*/
  | 'must_observe_first' | 'superseded'
  /** Level three: those that are given to the model in the AA error code, they're passed on.*/
  | 'helper_down' | 'permission_missing' | 'unsupported'
  | 'app_not_authorized' | 'occluded' | 'frontmost_mismatch' | 'focus_denied'
  | 'window_not_found' | 'window_changed' | 'window_minimized' | 'stale_capture'
  | 'elevated_target' | 'capture_blocked' | 'element_changed' | 'helper_disconnected';
