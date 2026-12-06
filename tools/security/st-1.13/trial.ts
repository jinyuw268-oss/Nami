// One test: take the "pre" listening, send it from one point to the service, and then repeat it, and then compare the new listening to who.
import { setTimeout as sleep } from 'node:timers/promises';
import type { Trial } from './judge.js';
import { listeners, newListeners, onDebugPort, type Listener } from './lsof.js';
import type { Method, SendResult } from './send.js';

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // Expected failure: no process (ESRCH; no permission (EPERM The sign is still there.
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

export interface TrialOptions {
  readonly id: string;
  readonly pid: number;
  readonly send: (method: Method, pid: number) => Promise<SendResult>;
  readonly method: Method;
  readonly settleMs?: number;
}

export async function runTrial(options: TrialOptions): Promise<Trial> {
  let before = await listeners();
  // 9229 is occupied by other processes: targets are not bound to the default port, even if they are awakened. They're not fake. Wait a minute, they're not gonna tell you what happened.
  for (let waited = 0; onDebugPort(before).length > 0; waited += 1000) {
    if (waited >= 40_000) throw new Error('9229 被别的进程占着，这次试验作废');
    await sleep(1000);
    before = await listeners();
  }
  const sent = await options.send(options.method, options.pid);
  const settle = options.settleMs ?? 2500;
  let fresh: Listener[] = [];
  for (let waited = 0; waited < settle; waited += 250) {
    await sleep(250);
    fresh = newListeners(before, await listeners());
    if (fresh.some((listener) => listener.pid === options.pid)) break;
  }
  return {
    sender: options.id,
    delivered: sent.delivered,
    detail: sent.detail,
    newByTarget: fresh.filter((listener) => listener.pid === options.pid),
    newByOthers: fresh.filter((listener) => listener.pid !== options.pid),
    aliveAfter: alive(options.pid),
  };
}
