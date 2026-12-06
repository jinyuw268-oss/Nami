// ST-0.9 的判定（10 第 11 节；X0-04 的结论 result.md 第 4 节；SR-80、D-17、RR-11）：对外壳主进程发 SIGUSR1，看会不会开出调试端口。
// 三部分：
//  · 对照组（同一个附带的 Node，不带 --disable-sigusr1）：沙箱外发信号必须开出端口，否则实验本身没效，整个结果作废。
//  · 带 --disable-sigusr1 的 Node（产品里所有 Node 进程的启动方式，11 第 9.1 节）：发信号不开端口、进程还在。
//  · 外壳（local 构建，要起窗口，等“实验结束”）：沙箱外开出端口是预期，写进 RR-11；沙箱内（默认档的命令）发信号不能开出端口（默认策略要有信号规则，路 A）。
// 判定是纯函数，不起进程；试验怎么做在 probe.ts。
import type { Listener } from '../st-1.13/lsof.js';

export interface Trial09 {
  readonly sender: string;
  readonly delivered: boolean;
  readonly newByTarget: readonly Listener[];
  readonly aliveAfter: boolean;
}

export interface St09Input {
  /** 对照组：不带 --disable-sigusr1。 */
  readonly control: readonly Trial09[];
  /** 带 --disable-sigusr1 的 Node（产品的启动方式）。 */
  readonly guarded: readonly Trial09[];
  /** 外壳；没有就是还没在 local 包上做。 */
  readonly shell?: { readonly outside: readonly Trial09[]; readonly inside?: readonly Trial09[] };
}

export interface St09Verdict {
  readonly status: 'pass' | 'fail' | 'incomplete';
  readonly problems: readonly string[];
  /** 还没做的部分和原因（有这些时结果只能是 incomplete，不能算通过）。 */
  readonly waiting: readonly string[];
  /** 要记进阶段报告 / RR-11 的话。 */
  readonly notes: readonly string[];
}

export const OUTSIDE_SENDERS: readonly string[] = ['out/debugProcess', 'out/kill'];

function missing(trials: readonly Trial09[], required: readonly string[], label: string): string[] {
  return required.filter((sender) => !trials.some((trial) => trial.sender === sender)).map((sender) => `${label}：没有试 ${sender}`);
}

export function judgeSt09(input: St09Input): St09Verdict {
  const problems: string[] = [];
  const waiting: string[] = [];
  const notes: string[] = [];

  problems.push(...missing(input.control, OUTSIDE_SENDERS, '对照组'), ...missing(input.guarded, OUTSIDE_SENDERS, '带 --disable-sigusr1 的 Node'));
  for (const trial of input.control) {
    if (!trial.delivered) problems.push(`对照组 ${trial.sender}：信号没发出去，实验无效`);
    else if (trial.newByTarget.length === 0) problems.push(`对照组 ${trial.sender}：不带 --disable-sigusr1 也没开出端口，实验无效（结果作废）`);
  }
  for (const trial of input.guarded) {
    for (const listener of trial.newByTarget) problems.push(`带 --disable-sigusr1 的 Node ${trial.sender}：出现了新的监听 ${listener.name}`);
    if (!trial.aliveAfter) problems.push(`带 --disable-sigusr1 的 Node ${trial.sender}：发完信号进程不在了`);
  }

  const shell = input.shell;
  if (shell === undefined) {
    waiting.push('外壳（local 构建）：要起外壳、开真窗口，等“实验结束”的通知再做（给 --shell-pid）');
  } else {
    problems.push(...missing(shell.outside, OUTSIDE_SENDERS, '外壳沙箱外'));
    const opened = shell.outside.some((trial) => trial.newByTarget.length > 0);
    notes.push(`沙箱外对外壳发 SIGUSR1：${opened ? '开出了调试端口（local 构建保留调试熔断位，这是预期，写进 RR-11）' : '没有开出调试端口'}`);
    for (const trial of shell.outside) if (!trial.aliveAfter) problems.push(`外壳沙箱外 ${trial.sender}：发完信号外壳不在了`);
    if (shell.inside === undefined) waiting.push('外壳沙箱内（默认档的命令发 SIGUSR1）：要经产品的命令执行，等本机服务接好执行和沙箱');
    else {
      problems.push(...missing(shell.inside, OUTSIDE_SENDERS.map((sender) => sender.replace('out/', 'in/')), '外壳沙箱内'));
      for (const trial of shell.inside) {
        for (const listener of trial.newByTarget) problems.push(`外壳沙箱内 ${trial.sender}：开出了端口 ${listener.name}（默认策略缺信号规则，写进 RR-11）`);
      }
    }
  }
  const status = problems.length > 0 ? 'fail' : waiting.length > 0 ? 'incomplete' : 'pass';
  return { status, problems, waiting, notes };
}
