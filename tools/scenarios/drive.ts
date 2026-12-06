// 场景的推进：虚拟时间只在“手上没有正在做的真实 I/O”时前进，每次 1 毫秒，所以每个等待都在它到期的那一刻被放行，
// 事件的 ts 与机器快慢无关（11 第 5.6 节第五件事：没有真实 I/O 时顺序只由虚拟时间和代码决定；有真实 I/O 就等它做完再走）。
// “正在做的 I/O”用 async_hooks 数：文件读写的请求（回调式、promise 式、关闭文件）建出来到结束之间算在手上。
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
  /** 虚拟时间最多走多久（毫秒）。 */
  virtualMs: number;
  /** 真实时间最多等多久（毫秒），防挂死。 */
  realMs: number;
}

export const DEFAULT_LIMITS: DriveLimits = { virtualMs: 10 * 60_000, realMs: 120_000 };

export class DriveTimeout extends Error {
  override readonly name = 'DriveTimeout';
}

/**
 * 手上没有真实 I/O，且 marker() 连着两轮没变，才算静下来。marker 给执行记录的最新序号之类，
 * 这样“I/O 刚做完、后续还在排”的那一下不会被当成静。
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

/** 推到 done() 为真；每一步先静下来再判、再拨钟。 */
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
 * 快进 ms 毫秒：每步先静下来，再一步拨到下一个到期的等待（没有就拨到终点）。每个等待仍在它到期的那一刻放行，
 * 只是两次到期之间不再 1 毫秒地走；静下来时没有到期的等待，中间也就没有事会发生。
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
