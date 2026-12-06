// ST-1.13 的判定：每次发信号之后，被测进程（本机服务）没有新的监听端口，更没有调试器端口。
// 别的进程新开的监听只记下，不算问题（机器上别的程序也开端口）。
// 两半的通过条件不一样：沙箱外信号要送到；沙箱内默认策略不给沙箱外进程发信号
// kill -USR1 被拒绝（operation not permitted）、process._debugProcess 返回 EPERM，才算沙箱内通过。
// 沙箱内如果把信号送到了，或者出现了新的监听，保持失败。
import type { Listener } from './lsof.js';

export interface Trial {
  readonly sender: string;
  readonly delivered: boolean;
  /** 发送器看到的输出，用来核对沙箱内是不是那两种拒绝。 */
  readonly detail: string;
  readonly newByTarget: readonly Listener[];
  readonly newByOthers: readonly Listener[];
  readonly aliveAfter: boolean;
}

/** 沙箱内这种出发点有没有被默认沙箱拒绝。不认识的出发点返回 undefined。 */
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

/** 问题清单；空表示通过。trials 为空算问题（什么都没试）。 */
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

/** 要求试的出发点：沙箱外两种，沙箱内（默认档的命令）两种。 */
export const REQUIRED_SENDERS: readonly string[] = ['out/debugProcess', 'out/kill', 'in/debugProcess', 'in/kill'];
