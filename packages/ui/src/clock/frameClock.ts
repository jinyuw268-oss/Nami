// 画面时钟（07 第 3.4 节）：画面只在“有事”时才画。变化来了调 invalidate，同一刻的多次合并成一帧；
// 有动画就接着请求下一帧；只有“某个时刻到了画面要变”的（倒计时、“已 8 秒”）设一个定时器，到点画一帧；
// 空闲时不排帧也不留定时器；页面不可见不排帧，回到前台立即画一帧（CR-24；07b 第 9 节“空闲不排任何帧”）。
// 本文件是 `packages/ui/src/` 里唯一允许碰帧与定时器的地方（check:uiclock）。真实的 requestAnimationFrame、
// performance.now、setTimeout 在 ClockEnv 的浏览器实现里（clock/browserEnv.ts，要 check:injected 的豁免，见 P1-25 计划第 3 节），
// 这里只对注入的 ClockEnv 说话，所以测试用手动推进的假环境。
import type { EpochMs } from '@product/protocol';
import type { ClientClock } from '@product/client';
import type { ServerClock } from './serverTime.js';

export interface ClockEnv {
  /** 本页面的单调本地时间（浏览器里是 performance.timeOrigin + performance.now()）。 */
  localNow(): EpochMs;
  requestFrame(fn: () => void): number;
  cancelFrame(handle: number): void;
  setTimer(fn: () => void, ms: number): number;
  clearTimer(handle: number): void;
  isVisible(): boolean;
  /** 页面可见性变化时回调；返回退订函数。 */
  onVisibilityChange(fn: () => void): () => void;
}

/** 回调告诉画面时钟“下一次需要重画是什么时候”：一个服务器时间、'animating'（下一帧就要）或 null（暂时不用）。 */
export interface FramePlan { readonly next: EpochMs | 'animating' | null }

export type InvalidateReason = 'event' | 'local' | 'live' | 'resize' | 'asset';

export interface FrameClockStats {
  readonly frames: number;
  readonly timers: number;
  readonly invalidations: Readonly<Record<string, number>>;
}

export interface FrameClock {
  /** 本帧的服务器时间：一帧里不变；还没有帧时是此刻的估计。 */
  now(): EpochMs;
  /** 此刻的服务器时间估计，不依赖有没有帧（命令的 sentAt 用）。 */
  peek(): EpochMs;
  invalidate(reason: InvalidateReason): void;
  onFrame(fn: (now: EpochMs) => FramePlan): () => void;
  /** 给 client 用的时钟：now 是本地时间（超时、退避按本地时间，不随服务器时间停住），定时器走注入的环境。 */
  clientClock(): ClientClock;
  stats(): FrameClockStats;
  /** 空闲 = 没有排着的帧、也没有在动画；数值边界的定时器不算（07 第 15.1 节 settled）。 */
  isIdle(): boolean;
  /** 下一次帧跑完而不再排帧时回调一次（只用一次）；返回退订函数。 */
  onSettled(fn: () => void): () => void;
  /** 停止响应页面可见性、取消已排的帧与定时器。 */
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
    // 帧回调里又有 invalidate：紧接着还有一帧，那一帧会重新问出边界，这里不设。
    if (frameHandle !== undefined || earliest === undefined) return;
    // 服务器时间停住时数值边界永远不会到，不设定时器；解冻后由 invalidate('live') 重新问。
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
