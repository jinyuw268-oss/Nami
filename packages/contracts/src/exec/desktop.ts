// Third floor: Desktop (06 Section 6; action type full text in 06b Section 13. Only one lease holder is present on the same desktop, with the rest queuing (Section 6.4).
import type { AgentId, AppIdentity, BlobRef, DeclaredEffect, DesktopId, LeaseId, LeaseReleaseReason, ToolCallId } from '@product/protocol';
import type { ActionContext, ComputerSession } from './computer.js';

export interface DesktopCapability {
  /** It's only here.local'. */
  desktops(): DesktopId[];
  requestLease(desktopId: DesktopId, agentId: AgentId, toolCallId: ToolCallId): DesktopLease;
}

export interface DesktopLease {
  readonly leaseId: LeaseId;
  readonly desktopId: DesktopId;
  readonly agentId: AgentId;
  readonly state: 'queued' | 'held' | 'released';
  /** It's time to cash it; the queue is canceled and the line is rejected.*/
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
  /** Only authorized.*/
  apps: { app: AppIdentity; authorized: true; running: boolean; frontmost: boolean }[];
  /** Unauthorized software windows are given only in quantity.*/
  otherWindowCount: number;
  windows: { windowId: string; appId: string; title: string; frame: Rect; onScreen: boolean; focused: boolean }[];
  target?: { windowId: string; image: BlobRef; imageWidth: number; imageHeight: number; pxPerPoint: number };
}

/** Screen coordinates, unit "points".*/
export interface Rect { x: number; y: number; width: number; height: number }

/** 06b Section 4.6.*/
export type Modifier = 'Meta' | 'Control' | 'Alt' | 'Shift';

/** effect Click, drag, enter, key must be filled (06 Section 6.3, 05 Section 18); observationId Expired or old Times stale_capture. */
export type DesktopAction =
  | { kind: 'click'; windowId: string; observationId: string; x: number; y: number;
      button?: 'left' | 'right' | 'middle'; count?: 1 | 2 | 3; modifiers?: Modifier[]; effect: DeclaredEffect }
  | { kind: 'drag'; windowId: string; observationId: string; from: { x: number; y: number }; to: { x: number; y: number }; effect: DeclaredEffect }
  | { kind: 'scroll'; windowId: string; observationId: string; x: number; y: number; dx: number; dy: number }
  | { kind: 'type'; windowId: string; text: string; method?: 'keys' | 'paste'; effect: DeclaredEffect }
  | { kind: 'key'; windowId: string; keys: string; effect: DeclaredEffect }
  | { kind: 'focus'; windowId: string };

export interface DesktopActionResult {
  /** Number of lower-level incidents actually sent out.*/
  sent: number;
  /** Corresponding supporting program log lines.*/
  helperLogSeq: number;
  /** type readback check; not read as null. */
  verified?: boolean | null;
  /** Default intercept of target window after action (key frame)phase=after). */
  after?: DesktopObservation;
}
