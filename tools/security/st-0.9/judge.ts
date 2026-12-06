// ST-0.9 of the Convention (10 § 11); X0-04 Conclusions result.md Section 4 SR-80, D-17, RR-11: The main external shell process SIGUSR1 See if you can open the debug port.
// Three parts:
//  Control Group (Same accompanying group)Node,No, I don't. --disable-sigusr1 The signal outside the sandbox must be open or the experiment itself is not working and the whole result is invalidated.
//  - Take--disable-sigusr1 It's...Node (all in the product)Node Method of launching the process, 11 Section 9.1: no signal, process is still in progress.
//  Shell (Cyclical)local Build, start the window, wait for the experiment to be completed: The port outside the sandbox is expected, written RR-11; the signal from the sandbox (the default slot command) cannot open the port (the default strategy requires a signal code, the road)A).
// It's a pure function, not a process; how to test probe.ts.
import type { Listener } from '../st-1.13/lsof.js';

export interface Trial09 {
  readonly sender: string;
  readonly delivered: boolean;
  readonly newByTarget: readonly Listener[];
  readonly aliveAfter: boolean;
}

export interface St09Input {
  /** Control group: not--disable-sigusr1. */
  readonly control: readonly Trial09[];
  /** - Take--disable-sigusr1 It's...Node (product start-up mode)*/
  readonly guarded: readonly Trial09[];
  /** The shell; no, just not here.local Pack it up.*/
  readonly shell?: { readonly outside: readonly Trial09[]; readonly inside?: readonly Trial09[] };
}

export interface St09Verdict {
  readonly status: 'pass' | 'fail' | 'incomplete';
  readonly problems: readonly string[];
  /** Part of and reason for what we haven't done.incomplete I can't count it through.*/
  readonly waiting: readonly string[];
  /** To write in the phase report /RR-11 If you want.*/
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
