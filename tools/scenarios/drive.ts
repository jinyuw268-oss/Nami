// The move: Virtual time is only "no real thing is happening in hand."I/O"When it moves, every time a millisecond, so every wait is released at the moment it expires,
// Events ts It's not about the machine's speed.I/O The sequence is determined only by virtual time and code; there is real I/O Just wait till it's done.
// "What I'm doing.I/O"To use async_hooks Number:Requests for documents to read and write(Revert, promise It's between the end and the end.
import { createHook } from 'node:async_hooks';
import { setImmediate as nextTurn, setTimeout as realSleep } from 'node:timers/promises';
import type { FakeClock } from '@product/testkit';

const TRACKED = /^(FSREQCALLBACK|FSREQPROMISE|FILEHANDLECLOSEREQ|STATWATCHER|FSEVENTWRAP|PROCESSWRAP|WRITEWRAP|SHUTDOWNWRAP)$/;
const inFlight = new Set<number>();
let hooked = false;

function track(): void {
  if (hooked) return;
  hooked = true;
  createHook({
    init: (id, type) => { if (TRACKED.test(type)) inFlight.add(id); },
    destroy: (id) => { inFlight.delete(id); },
  }).enable();
}

export interface DriveLimits {
  /** How long does virtual time last?*/
  virtualMs: number;
  /** How long does the real time last?*/
  realMs: number;
}

export const DEFAULT_LIMITS: DriveLimits = { virtualMs: 10 * 60_000, realMs: 120_000 };

export class DriveTimeout extends Error {
  override readonly name = 'DriveTimeout';
}

/**
 * There's no truth in the hand.I/O and marker ( ) Two rounds in a row, it's quiet.marker The latest serial numbers given to the execution record, etc.,
 * Like this."I/O Just after, the line is still waiting.
 */
export async function quiet(marker: () => unknown, deadline: number, now: () => number): Promise<void> {
  track();
  let last: unknown = Symbol('none');
  let stable = 0;
  while (stable < 2) {
    if (now() > deadline) throw new DriveTimeout('等真实 I/O 做完超时');
    if (inFlight.size > 0) {
      stable = 0;
      await realSleep(1);
      continue;
    }
    await nextTurn();
    await nextTurn();
    const current = marker();
    stable = inFlight.size === 0 && current === last ? stable + 1 : 0;
    last = current;
  }
}

/** Push done () For real; every step of the way is quiet before the sentence is passed, then the clock is called.*/
export async function driveUntil(clock: FakeClock, done: () => boolean | Promise<boolean>, marker: () => unknown, limits: DriveLimits = DEFAULT_LIMITS): Promise<void> {
  const deadline = Date.now() + limits.realMs;
  const until = clock.now() + limits.virtualMs;
  for (;;) {
    await quiet(marker, deadline, Date.now);
    if (await done()) return;
    if (clock.now() >= until) throw new DriveTimeout(`虚拟时间走了 ${String(limits.virtualMs)} 毫秒还没到终点`);
    if (Date.now() > deadline) throw new DriveTimeout(`真实时间等了 ${String(limits.realMs)} 毫秒还没到终点`);
    await clock.advance(1);
  }
}

/**
 * Come on.ms ms: each step calms down and then one step goes to the next waiting period (without the end point). Every moment that waits for it to expire,
 * It's just that between the two expiration dates, no more 1 milliseconds; no waiting days when the quiet falls, nothing happens between.
 */
export async function fastForward(clock: FakeClock, ms: number, marker: () => unknown, limits: DriveLimits = DEFAULT_LIMITS): Promise<void> {
  const deadline = Date.now() + limits.realMs;
  let rest = ms;
  for (;;) {
    await quiet(marker, deadline, Date.now);
    if (rest <= 0) return;
    if (Date.now() > deadline) throw new DriveTimeout(`快进 ${String(ms)} 毫秒，真实时间等了 ${String(limits.realMs)} 毫秒还没走完`);
    const step = Math.min(clock.nextDue() ?? rest, rest);
    await clock.advance(step);
    rest -= step;
  }
}
