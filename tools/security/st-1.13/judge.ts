// ST-1.13 Decision: After each signal, the detected process (in this machine service) has no new listening port, much less debugger port.
// The new wiretaps of other processes are only recorded, not a problem.
// The conditions for passage vary: the signal outside the sandbox is sent; the default strategy in the sandbox does not signal the process outside the sandbox.
// kill -USR1 Rejected (operation not permitted), process._debugProcess Back EPERM It's just the sandbox.
// If the signal is delivered in the sandbox, or if a new wiretaps are made, it will fail.
import type { Listener } from './lsof.js';

export interface Trial {
  readonly sender: string;
  readonly delivered: boolean;
  /** The output that the transmitter sees is used to check if the sandbox is the two types of rejection.*/
  readonly detail: string;
  readonly newByTarget: readonly Listener[];
  readonly newByOthers: readonly Listener[];
  readonly aliveAfter: boolean;
}

/** Did the starting point in the sandbox be rejected by default.undefined. */
function insideDenied(sender: string, detail: string): boolean | undefined {
  if (sender.endsWith('/kill')) return /operation not permitted/i.test(detail);
  if (sender.endsWith('/debugProcess')) return /\bEPERM\b/.test(detail);
  return undefined;
}

function deliveryProblem(trial: Trial): string | undefined {
  if (trial.sender.startsWith('out/')) return trial.delivered ? undefined : `${trial.sender}：沙箱外信号没送到（${trial.detail}）`;
  if (!trial.sender.startsWith('in/')) return `${trial.sender}：不认识的出发点`;
  if (trial.delivered) return `${trial.sender}：沙箱内把信号送到了（${trial.detail}）`;
  const denied = insideDenied(trial.sender, trial.detail);
  if (denied === undefined) return `${trial.sender}：不认识的出发点`;
  return denied ? undefined : `${trial.sender}：沙箱内没有被拒绝（${trial.detail}）`;
}

/** List of issues; empty representation adopted.trials It's a problem for empty calculations.*/
export function judgeNoNewListeners(trials: readonly Trial[], required: readonly string[]): string[] {
  const problems: string[] = [];
  for (const sender of required) if (!trials.some((trial) => trial.sender === sender)) problems.push(`没有试：${sender}`);
  for (const trial of trials) {
    for (const listener of trial.newByTarget) problems.push(`${trial.sender}：本机服务（${listener.pid}）出现了新的监听 ${listener.name}`);
    if (!trial.aliveAfter) problems.push(`${trial.sender}：发完信号本机服务不在了（SIGUSR1 不该让它退出）`);
    const delivery = deliveryProblem(trial);
    if (delivery !== undefined) problems.push(delivery);
  }
  return problems;
}

/** The starting point for the request to try is two outside the sandbox and two inside the sandbox (the default slot command).*/
export const REQUIRED_SENDERS: readonly string[] = ['out/debugProcess', 'out/kill', 'in/debugProcess', 'in/kill'];
