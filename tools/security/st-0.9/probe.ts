// ST-0.9 Proofs (transplanted from phase 0)X0-04 not imported from the Experiment Directory; 10 Section 11 ST-0.9,11 I'm sorry 4.2 Section).
// No, I'm not.Electron, do not open the window: start two frees on your own Node (Classing group does not--disable-sigusr1 Two rounds from the sandbox.SIGUSR1,
// See if there's a new listening port.lsof The part of the shell.shell-pid: local We'll do it after the experiment.
// and X0-04 One of the different things: tried.Node Both...inspect-port= 0, the signal awakening debugger bound to a random port, not the default 9229,
// The other program on the machine is in the shape of 9229, or several lines running the probe simultaneously, without interference.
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
    // Expected failure: no process (ESRCH; no permission (EPERM The sign is still there.
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

export interface IdleNode { readonly pid: number; stop(): Promise<void> }

/** I'm gonna start a free one.Node (the one that comes with it or the one that's on the way); guarded Why do you take--disable-sigusr1 I'm running out of time.stop () Ended by process number.*/
export async function startIdleNode(nodePath: string, guarded: boolean): Promise<IdleNode> {
  const child = spawn(nodePath, [...(guarded ? NODE_REQUIRED_ARGS : []), '--inspect-port=0', '-e', 'setTimeout(() => undefined, 600000)'], { stdio: 'ignore', env: { PATH: '' } });
  const pid = child.pid;
  if (pid === undefined) throw new Error('空闲的 Node 起不来');
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
  child.once('error', () => undefined); // Expected failure: no start or start pid Empty Report;The end error doesn't affect the cleanup..
  await sleep(400); // Let it go to the freeway.
  return {
    pid,
    stop: async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await closed;
    },
  };
}

export interface TrialOptions { readonly id: string; readonly pid: number; readonly method: Method; readonly settleMs?: number }

/** A test.:Remove"Front"The listening. → Out of the sandbox once. → Repeat"Back",See if there's a new wiretapping that's part of the detected process.. */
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

/** For a new free time Node Two demarches outside the sandbox (each with a new process, the results of the previous one do not affect the latter).*/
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

/** The part of the shell: yes.local Builds the main shell process (--shell-pid Two outside sandboxes. First the shell, so it's not in the default process.*/
export async function runShellOutside(shellPid: number): Promise<Trial09[]> {
  const out: Trial09[] = [];
  for (const method of ['debugProcess', 'kill'] as const) out.push(await runOutsideTrial({ id: `out/${method}`, pid: shellPid, method }));
  return out;
}
