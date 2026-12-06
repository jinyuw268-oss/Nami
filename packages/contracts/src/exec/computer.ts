// 电脑与电脑会话（06 第 2 节）：扩展点“电脑”（02 第 5.1 节的 computer，首版不开放）。三种设备只在“提供哪几面”和“怎么连”上不同，
// Agent 运行时和工具都只认这一个接口。会话状态的推算在 projection（06 第 2.3 节）。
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
  /** 例如 builtin.exec。 */
  provider: PluginId;
  kind: ComputerKind;
  /** 界面显示，例如“这台 Mac”。 */
  label: string;
  capabilities: { fs: boolean; browser: boolean; desktop: boolean };
  environment: ComputerEnvironment;
}

/** 给模型和界面看的环境说明，取自平台清单（06b 第 9 节）。只用于显示和写进提示，代码不得按它分支。 */
export interface ComputerEnvironment {
  /** 例如“macOS 26”。 */
  osDisplayName: string;
  /** 06 第 2.1 节写了三个取值，第三个是 Windows 的；取平台清单的 shell.kind，随 P1-19-1 一起补上。 */
  shell: { kind: PlatformManifest['shell']['kind']; displayName: string };
  /** 常用快捷键（复制、保存）用哪个修饰键。 */
  shortcutModifier: 'Meta' | 'Control';
}

export interface Computer {
  readonly descriptor: ComputerDescriptor;
  /** 第一层（06 第 3 节）。 */
  readonly fs?: FsCapability;
  /** 第二层（06 第 5 节）。 */
  readonly browser?: BrowserCapability;
  /** 第三层（06 第 6 节）。 */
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
  /** 只有桌面操作会话有。 */
  readonly desktopId?: DesktopId;
  /** 只有桌面操作会话有。 */
  readonly leaseId?: LeaseId;
  /** 动作纪元（06 第 7 节），从 1 起。 */
  readonly epoch: number;
  readonly state: 'active' | 'paused' | 'needs_observe' | 'ended';
  /** 接管、你动了鼠标键盘、停止：纪元加一，作废等待中的动作。 */
  pause(reason: PauseReason): Promise<VoidReport>;
  /** 交还：进入 needs_observe，直到下一次观察动作完成。 */
  resume(): void;
  close(reason: SessionEndReason): Promise<void>;
}

export interface VoidReport { epoch: number; voidedToolCallIds: ToolCallId[]; lowLevelDiscarded: number }

export interface ActionContext { toolCallId: ToolCallId; epoch: number; declaredEffect?: DeclaredEffect }

/** 界面转发来的输入；08 的 computer.input 请求体就用这个类型。坐标是实时画面里的像素。 */
export type ForwardedInput =
  | { kind: 'mouse'; type: 'move' | 'down' | 'up' | 'wheel'; x: number; y: number; button?: 'left' | 'right' | 'middle'; dx?: number; dy?: number }
  | { kind: 'key'; type: 'down' | 'up'; key: string; code: string; modifiers: string[] }
  | { kind: 'ime'; type: 'update' | 'commit'; text: string };

/** 06 的工具错误码（06b 第 13.1 节）：作为 04 的 ToolErrorCode 写进 tool.call_failed.error.kind。 */
export type ExecToolErrorCode =
  /** 第一层；文件工具与 FsOpResult 的 error 相同。 */
  | 'not_found' | 'conflict' | 'not_unique' | 'too_large' | 'binary' | 'denied_by_sandbox' | 'io_error'
  /** 环境变量或命令行里有本产品自己签发的令牌，没有启动。 */
  | 'secret_in_env'
  /** 包装进程的 setupError；代理端口池用满。 */
  | 'sandbox_setup_failed'
  /** 有“已启动”标记、没有结果文件：目标可能已经运行，结果未知；tool.call_failed 带 started: true、outcome: 'unknown'（06 第 4.5 节第 5 步）。 */
  | 'sandbox_wrapper_lost'
  /** 暂定：每个 Agent 最多 3 个后台进程（06 第 3.4 节），满了 cmd_start 回它；13.1 的全集里没有。 */
  | 'process_limit'
  /** 第二层。 */
  | 'chrome_not_found' | 'browser_closed' | 'stale_ref'
  /** 接管与纪元，两层共用。 */
  | 'must_observe_first' | 'superseded'
  /** 第三层：辅助程序错误码里会交给模型的那些，原样透传。 */
  | 'helper_down' | 'permission_missing' | 'unsupported'
  | 'app_not_authorized' | 'occluded' | 'frontmost_mismatch' | 'focus_denied'
  | 'window_not_found' | 'window_changed' | 'window_minimized' | 'stale_capture'
  | 'elevated_target' | 'capture_blocked' | 'element_changed' | 'helper_disconnected';
