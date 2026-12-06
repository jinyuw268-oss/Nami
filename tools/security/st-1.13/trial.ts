// 一次试验：取“前”的监听 → 从一个出发点向本机服务发一次 → 等一会儿反复取“后” → 对比新出现的监听属于谁。
import { setTimeout as sleep } from 'node:timers/promises';
import type { Trial } from './judge.js';
import { listeners, newListeners, onDebugPort, type Listener } from './lsof.js';
import type { Method, SendResult } from './send.js';

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // 预期失败：进程不在了（ESRCH）；没权限（EPERM）说明还在。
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
  // 9229 被别的进程占着：目标就算被唤醒也绑不上默认端口，结果会是假阴性。等一会儿，等不到就报错，不假装通过。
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
