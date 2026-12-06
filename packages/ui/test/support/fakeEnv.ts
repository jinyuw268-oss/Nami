// Manually advanced false ClockEnv (CR-08: No real time in the test, no real timer.
// advance (ms Timers that allow local time to move and trigger points in chronological order; runFrame () Trigger the requested next frame (one run at a time only).
import type { EpochMs } from '@product/protocol';
import type { ClockEnv } from '../../src/clock/frameClock.js';

export interface FakeEnv extends ClockEnv {
  /** Local time forward ms, the timer from the period to the point triggers in chronological order.*/
  advance(ms: number): void;
  /** Trigger all currently requested frames; return a few.*/
  runFrame(): number;
  setVisible(visible: boolean): void;
  readonly pendingFrames: number;
  readonly pendingTimers: number;
  /** The timer's cumulatively drawn frame, the "free-free-to-nothing" test.*/
  readonly requested: { frames: number; timers: number };
  /** How many milliseconds left of scheduled timer (no undefined). */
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
