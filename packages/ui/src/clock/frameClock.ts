// Image clock (07 Section 3.4): The image is only painted when there is something. Change is coming.invalidate, multiple times at the same time, in a frame;
// Animation is then requested to the next frame; only "sometimes the image is changing" (the countdown, "eight seconds") is set up to a frame;
// Free frame and timer; page is not visible and a frame is drawn immediately back to the front desk (CR-24; 07b Section 9 "No frame left to free".
// This is the document.`packages/ui/src/`The only place in the world where frames and timers are allowed to be touched.check:uiclock It's true.requestAnimationFrame,
// performance.now, setTimeout Yes.ClockEnv Browser Inline (in)clock/browserEnv.ts Yes.check:injected of the Convention on the Elimination of All Forms of Discrimination against Women, see P1-25 The project is based on the following:
// It's just infusion here.ClockEnv Talk, so test the artificially driven false environment.
import type { EpochMs } from '@product/protocol';
import type { ClientClock } from '@product/client';
import type { ServerClock } from './serverTime.js';

export interface ClockEnv {
  /** Single-telephone local time on this page (in browser)performance.timeOrigin + performance.now ()). */
  localNow(): EpochMs;
  requestFrame(fn: () => void): number;
  cancelFrame(handle: number): void;
  setTimer(fn: () => void, ms: number): number;
  clearTimer(handle: number): void;
  isVisible(): boolean;
  /** Turn back when page visibility changes; return to the abort function.*/
  onVisibilityChange(fn: () => void): () => void;
}

/** Back to the video clock, "When's the next time you need to redraw?": a server time, animating'(Next frame) or null Not for now.*/
export interface FramePlan { readonly next: EpochMs | 'animating' | null }

export type InvalidateReason = 'event' | 'local' | 'live' | 'resize' | 'asset';

export interface FrameClockStats {
  readonly frames: number;
  readonly timers: number;
  readonly invalidations: Readonly<Record<string, number>>;
}

export interface FrameClock {
  /** The server time on this frame: it's the same in the frame; the estimate is the moment.*/
  now(): EpochMs;
  /** The server time estimate at this point is not dependent on frame or no frame.sentAt- I'll use it.*/
  peek(): EpochMs;
  invalidate(reason: InvalidateReason): void;
  onFrame(fn: (now: EpochMs) => FramePlan): () => void;
  /** Here.client Clock used: now It's local time (overtime, evasive time, not stopping with server time) and the timer walks into the environment.*/
  clientClock(): ClientClock;
  stats(): FrameClockStats;
  /** Free = no frame or animation; timers for numerical boundaries are not counted (07 Section 15.1 settled). */
  isIdle(): boolean;
  /** Retrace once (only once) the next frame runs and no more frames; return the aborting function.*/
  onSettled(fn: () => void): () => void;
  /** Stop responding to page visibility, cancel the queued frame and timer.*/
  dispose(): void;
}

export function createFrameClock(env: ClockEnv, server: ServerClock): FrameClock {
  const listeners = new Set<(now: EpochMs) => FramePlan>();
  const settledWaiters = new Set<() => void>();
  const invalidations: Record<string, number> = {};
  let frameHandle: number | undefined;
  let boundaryHandle: number | undefined;
  let frameTime: EpochMs | undefined;
  let frames = 0;
  let timers = 0;
  let disposed = false;

  const peek = (): EpochMs => server.now(env.localNow());

  const clearBoundary = (): void => {
    if (boundaryHandle === undefined) return;
    env.clearTimer(boundaryHandle);
    boundaryHandle = undefined;
  };

  const requestFrame = (): void => {
    if (disposed || frameHandle !== undefined || !env.isVisible()) return;
    frameHandle = env.requestFrame(runFrame);
  };

  function runFrame(): void {
    frameHandle = undefined;
    if (disposed || !env.isVisible()) return;
    clearBoundary();
    frames += 1;
    const now = peek();
    frameTime = now;
    let animating = false;
    let earliest: EpochMs | undefined;
    for (const listener of [...listeners]) {
      if (!listeners.has(listener)) continue;
      const plan = listener(now);
      if (plan.next === 'animating') animating = true;
      else if (plan.next !== null && (earliest === undefined || plan.next < earliest)) earliest = plan.next;
    }
    if (animating) { requestFrame(); return; }
    scheduleBoundary(earliest);
    if (frameHandle === undefined) flushSettled();
  }

  function scheduleBoundary(earliest: EpochMs | undefined): void {
    // There's more in the frame.invalidate There's a frame right next to it, and it's gonna ask the border again, and it's not gonna be here.
    if (frameHandle !== undefined || earliest === undefined) return;
    // Numerical boundary never reaches when server time is stopped, no timers set; by unfrozen invalidate ('live I'm gonna ask you again.
    if (server.frozen) return;
    const delay = Math.max(1, Math.ceil(earliest - peek()));
    timers += 1;
    boundaryHandle = env.setTimer(() => { boundaryHandle = undefined; requestFrame(); }, delay);
  }

  function flushSettled(): void {
    for (const fn of [...settledWaiters]) {
      settledWaiters.delete(fn);
      fn();
    }
  }

  const offVisibility = env.onVisibilityChange(() => {
    if (disposed) return;
    if (env.isVisible()) { requestFrame(); return; }
    clearBoundary();
    if (frameHandle !== undefined) { env.cancelFrame(frameHandle); frameHandle = undefined; }
  });

  return {
    now: () => frameTime ?? peek(),
    peek,
    invalidate(reason) {
      invalidations[reason] = (invalidations[reason] ?? 0) + 1;
      if (disposed) return;
      clearBoundary();
      requestFrame();
    },
    onFrame(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    clientClock: () => ({
      now: () => env.localNow(),
      setTimeout: (fn, ms) => env.setTimer(fn, ms),
      clearTimeout: (handle) => { env.clearTimer(handle); },
    }),
    stats: () => ({ frames, timers, invalidations: { ...invalidations } }),
    isIdle: () => frameHandle === undefined,
    onSettled(fn) {
      settledWaiters.add(fn);
      return () => { settledWaiters.delete(fn); };
    },
    dispose() {
      disposed = true;
      offVisibility();
      clearBoundary();
      if (frameHandle !== undefined) { env.cancelFrame(frameHandle); frameHandle = undefined; }
      listeners.clear();
      settledWaiters.clear();
    },
  };
}
