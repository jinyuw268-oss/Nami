// 手动推进的假 ClockEnv（CR-08：测试里也不读真实时间、不排真实定时器）。
// advance(ms) 让本地时间前进并按时间顺序触发到点的定时器；runFrame() 触发已请求的下一帧（一次只跑一批）。
import type { EpochMs } from '@product/protocol';
import type { ClockEnv } from '../../src/clock/frameClock.js';

export interface FakeEnv extends ClockEnv {
  /** 本地时间前进 ms，期间到点的定时器按时间顺序触发。 */
  advance(ms: number): void;
  /** 触发当前已请求的所有帧回调；返回跑了几个。 */
  runFrame(): number;
  setVisible(visible: boolean): void;
  readonly pendingFrames: number;
  readonly pendingTimers: number;
  /** 已排过的帧、定时器的累计次数，给“空闲什么都不排”的测试用。 */
  readonly requested: { frames: number; timers: number };
  /** 排定中的定时器还剩多少毫秒（没有则 undefined）。 */
  nextTimerIn(): number | undefined;
}

export function createFakeEnv(start: EpochMs = 1_000_000): FakeEnv {
  let local = start;
  let visible = true;
  let nextHandle = 1;
  const frames = new Map<number, () => void>();
  const timers = new Map<number, { at: EpochMs; fn: () => void }>();
  const listeners = new Set<() => void>();
  const requested = { frames: 0, timers: 0 };

  const env: FakeEnv = {
    localNow: () => local,
    requestFrame(fn) { const h = nextHandle++; frames.set(h, fn); requested.frames += 1; return h; },
    cancelFrame(h) { frames.delete(h); },
    setTimer(fn, ms) { const h = nextHandle++; timers.set(h, { at: local + ms, fn }); requested.timers += 1; return h; },
    clearTimer(h) { timers.delete(h); },
    isVisible: () => visible,
    onVisibilityChange(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    advance(ms) {
      const target = local + ms;
      for (;;) {
        let dueHandle: number | undefined;
        let due: { at: EpochMs; fn: () => void } | undefined;
        for (const [h, t] of timers) if (t.at <= target && (due === undefined || t.at < due.at)) { dueHandle = h; due = t; }
        if (dueHandle === undefined || due === undefined) break;
        timers.delete(dueHandle);
        local = Math.max(local, due.at);
        due.fn();
      }
      local = target;
    },
    runFrame() {
      const batch = [...frames.values()];
      frames.clear();
      for (const fn of batch) fn();
      return batch.length;
    },
    setVisible(next) { visible = next; for (const fn of [...listeners]) fn(); },
    get pendingFrames() { return frames.size; },
    get pendingTimers() { return timers.size; },
    requested,
    nextTimerIn() {
      let min: number | undefined;
      for (const t of timers.values()) if (min === undefined || t.at - local < min) min = t.at - local;
      return min;
    },
  };
  return env;
}
