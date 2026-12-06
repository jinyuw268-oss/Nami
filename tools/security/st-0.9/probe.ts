// ST-0.9 的探针（移植自阶段 0 的 X0-04，不从实验目录导入；10 第 11 节 ST-0.9，11 第 4.2 节）。
// 不起 Electron、不开窗口的部分：自己起两个空闲的 Node（对照组不带 --disable-sigusr1，另一个带），从沙箱外各发两次 SIGUSR1，
// 看有没有新的监听端口（lsof，按进程号归属）。外壳那一部分（--shell-pid：local 构建的外壳）等“实验结束”再做。
// 与 X0-04 的一处不同：被试的 Node 都带 --inspect-port=0，信号唤醒的调试器绑随机端口，不占默认的 9229，
// 机器上别的程序占着 9229、或几条线同时跑这个探针，都不会互相干扰（判定看“被测进程名下有没有新监听”，不看端口号）。
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { NODE_REQUIRED_ARGS } from '@product/protocol';
import { listeners, newListeners, type Listener } from '../st-1.13/lsof.js';
import { sendOutside, type Method } from '../st-1.13/send.js';
import type { Trial09 } from './judge.js';

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // 预期失败：进程不在了（ESRCH）；没权限（EPERM）说明还在。
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

export interface IdleNode { readonly pid: number; stop(): Promise<void> }

/** 起一个空闲的 Node（附带的那个或当前这个）；guarded 为真就带 --disable-sigusr1。用完要 stop()，按进程号结束。 */
export async function startIdleNode(nodePath: string, guarded: boolean): Promise<IdleNode> {
  const child = spawn(nodePath, [...(guarded ? NODE_REQUIRED_ARGS : []), '--inspect-port=0', '-e', 'setTimeout(() => undefined, 600000)'], { stdio: 'ignore', env: { PATH: '' } });
  const pid = child.pid;
  if (pid === undefined) throw new Error('空闲的 Node 起不来');
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
  child.once('error', () => undefined); // 预期失败：起不来由 pid 为空报告；结束时的错误不影响清理。
  await sleep(400); // 让它走到空闲，信号处理就位
  return {
    pid,
    stop: async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await closed;
    },
  };
}

export interface TrialOptions { readonly id: string; readonly pid: number; readonly method: Method; readonly settleMs?: number }

/** 一次试验：取“前”的监听 → 沙箱外发一次 → 反复取“后”，看新出现的监听里有没有属于被测进程的。 */
export async function runOutsideTrial(options: TrialOptions): Promise<Trial09> {
  const before = await listeners();
  const sent = await sendOutside(options.method, options.pid);
  const settle = options.settleMs ?? 2500;
  let fresh: Listener[] = [];
  for (let waited = 0; waited < settle; waited += 250) {
    await sleep(250);
    fresh = newListeners(before, await listeners());
    if (fresh.some((listener) => listener.pid === options.pid)) break;
  }
  return { sender: options.id, delivered: sent.delivered, newByTarget: fresh.filter((listener) => listener.pid === options.pid), aliveAfter: alive(options.pid) };
}

/** 对一个新起的空闲 Node 做沙箱外的两种发法（每种用一个新进程，前一次的结果不影响后一次）。 */
export async function runIdleTrials(nodePath: string, guarded: boolean, settleMs?: number): Promise<Trial09[]> {
  const out: Trial09[] = [];
  for (const method of ['debugProcess', 'kill'] as const) {
    const target = await startIdleNode(nodePath, guarded);
    try {
      out.push(await runOutsideTrial({ id: `out/${method}`, pid: target.pid, method, ...(settleMs === undefined ? {} : { settleMs }) }));
    } finally {
      await target.stop();
    }
  }
  return out;
}

/** 外壳那一部分：对 local 构建的外壳主进程（--shell-pid）做沙箱外的两种。要先起外壳（开窗口），所以不在默认流程里。 */
export async function runShellOutside(shellPid: number): Promise<Trial09[]> {
  const out: Trial09[] = [];
  for (const method of ['debugProcess', 'kill'] as const) out.push(await runOutsideTrial({ id: `out/${method}`, pid: shellPid, method }));
  return out;
}
