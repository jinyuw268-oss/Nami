// 第三层：桌面（06 第 6 节；动作类型全文在 06b 第 13 节）。同一桌面同时只有一个租约持有者，其余排队（06 第 6.4 节）。
import type { AgentId, AppIdentity, BlobRef, DeclaredEffect, DesktopId, LeaseId, LeaseReleaseReason, ToolCallId } from '@product/protocol';
import type { ActionContext, ComputerSession } from './computer.js';

export interface DesktopCapability {
  /** 本机只有 'local'。 */
  desktops(): DesktopId[];
  requestLease(desktopId: DesktopId, agentId: AgentId, toolCallId: ToolCallId): DesktopLease;
}

export interface DesktopLease {
  readonly leaseId: LeaseId;
  readonly desktopId: DesktopId;
  readonly agentId: AgentId;
  readonly state: 'queued' | 'held' | 'released';
  /** 轮到它时兑现；排队中被取消则拒绝。 */
  readonly granted: Promise<DesktopSession>;
  release(reason: LeaseReleaseReason): Promise<void>;
}

export interface DesktopSession extends ComputerSession {
  readonly kind: 'desktop';
  observe(opts: { appId?: string; windowId?: string; scope?: 'window' | 'app' }, ctx: ActionContext): Promise<DesktopObservation>;
  act(action: DesktopAction, ctx: ActionContext): Promise<DesktopActionResult>;
  release(reason: 'done'): Promise<void>;
}

export interface DesktopObservation {
  observationId: string;
  epoch: number;
  /** 只列已授权的。 */
  apps: { app: AppIdentity; authorized: true; running: boolean; frontmost: boolean }[];
  /** 未授权软件的窗口只给数量。 */
  otherWindowCount: number;
  windows: { windowId: string; appId: string; title: string; frame: Rect; onScreen: boolean; focused: boolean }[];
  target?: { windowId: string; image: BlobRef; imageWidth: number; imageHeight: number; pxPerPoint: number };
}

/** 屏幕坐标，单位“点”。 */
export interface Rect { x: number; y: number; width: number; height: number }

/** 06b 第 4.6 节。 */
export type Modifier = 'Meta' | 'Control' | 'Alt' | 'Shift';

/** effect：点击、拖动、输入、按键必填（06 第 6.3 节，05 第 18 节）；observationId 过期或属于旧纪元时报 stale_capture。 */
export type DesktopAction =
  | { kind: 'click'; windowId: string; observationId: string; x: number; y: number;
      button?: 'left' | 'right' | 'middle'; count?: 1 | 2 | 3; modifiers?: Modifier[]; effect: DeclaredEffect }
  | { kind: 'drag'; windowId: string; observationId: string; from: { x: number; y: number }; to: { x: number; y: number }; effect: DeclaredEffect }
  | { kind: 'scroll'; windowId: string; observationId: string; x: number; y: number; dx: number; dy: number }
  | { kind: 'type'; windowId: string; text: string; method?: 'keys' | 'paste'; effect: DeclaredEffect }
  | { kind: 'key'; windowId: string; keys: string; effect: DeclaredEffect }
  | { kind: 'focus'; windowId: string };

export interface DesktopActionResult {
  /** 实际发出的底层事件数。 */
  sent: number;
  /** 对应的辅助程序日志行。 */
  helperLogSeq: number;
  /** type 的读回核对；读不到为 null。 */
  verified?: boolean | null;
  /** 动作后默认再截一次目标窗口（关键帧 phase=after）。 */
  after?: DesktopObservation;
}
