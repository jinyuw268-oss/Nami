// 包装进程中途没了以后的善后（06 第 4.5 节第 5 步；06b 第 6.4 节）：
// “已启动”标记说明目标起来过，包装进程却没留下结果：目标多半作为孤儿还在跑。把它的进程组收掉之前，先核对两件事——
// 标记里的进程号还活着、而且这个进程的启动时间和标记里的 startedAt 对得上（进程号可能已被别的程序重用，认错了会杀掉无关的进程）。
// 对不上就不杀，原样列进 leftovers。收掉的进程个数记进 reaped。
// 查进程用系统自带的 ps（本机服务不自己读内核的进程表）；换实现只要换 ProcessProbe。
import { execFile } from 'node:child_process';
import type { Clock, StartedMarker } from '@product/contracts';
import type { EpochMs } from '@product/protocol';

/** 标记里的启动时间和进程实际启动时间最多差多少毫秒算对得上：ps 的已运行时间只有秒的精度，再加上取时间的先后。 */
export const START_TOLERANCE_MS = 3000;
/** 收组时每隔多久看一次组还在不在。 */
export const REAP_POLL_MS = 50;

export interface ProcessDescription { startedAt: EpochMs; command: string }

export interface ProcessProbe {
  /** 这个进程号的进程：启动时间和命令行；不在了为 undefined。 */
  describe(pid: number): Promise<ProcessDescription | undefined>;
  /** 进程组里现在有几个进程（组号就是 pid）。 */
  groupSize(pgid: number): Promise<number>;
}

export interface ReapOutcome { reaped: number; leftovers: { pid: number; command: string }[] }

function run(command: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(command, args, { env: { LC_ALL: 'C' }, encoding: 'utf8' }, (error, stdout) => {
      // 预期失败：ps 在没有这个进程时以非零码退出；输出为空就是“没有”
      resolve(error === null ? stdout : '');
    });
  });
}

/** ps 的 etime：[[天-]时:]分:秒，换成秒；认不出为 undefined。 */
export function parseElapsed(text: string): number | undefined {
  const match = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(text.trim());
  if (match === null) return undefined;
  const [, days, hours, minutes, seconds] = match;
  return Number(days ?? 0) * 86_400 + Number(hours ?? 0) * 3600 + Number(minutes) * 60 + Number(seconds);
}

export function psProbe(clock: Clock): ProcessProbe {
  return {
    describe: async (pid) => {
      const line = (await run('ps', ['-o', 'etime=,command=', '-p', String(pid)])).split('\n')[0]?.trim() ?? '';
      const split = /^(\S+)\s+(.*)$/.exec(line);
      if (split === null) return undefined;
      const elapsed = parseElapsed(split[1] ?? '');
      if (elapsed === undefined) return undefined;
      return { startedAt: clock.now() - elapsed * 1000, command: split[2] ?? '' };
    },
    groupSize: async (pgid) => (await run('ps', ['-A', '-o', 'pgid='])).split('\n').filter((line) => line.trim() === String(pgid)).length,
  };
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // 预期失败：ESRCH 是进程没了；EPERM 是进程在、只是不归我们（也算在）
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {
    // 预期失败：组已经没了；退回对进程本人发（它也不在了就什么都不做）
    try {
      process.kill(pid, signal);
    } catch {
      // 预期失败：进程也没了
      return;
    }
  }
}

export interface ReapDeps { probe: ProcessProbe; clock: Clock; graceMs: number }

/** 在组里的人都没了就返回；每隔 REAP_POLL_MS 看一次，到 budgetMs 还在就返回 false。 */
async function gone(pid: number, deps: ReapDeps, budgetMs: number): Promise<boolean> {
  for (let waited = 0; waited <= budgetMs; waited += REAP_POLL_MS) {
    if (!alive(pid)) return true;
    await deps.clock.sleep(REAP_POLL_MS, new AbortController().signal);
  }
  return !alive(pid);
}

/** 核对标记再收组：进程号对得上才杀；没了不用收；对不上列进 leftovers，不杀。 */
export async function reapOrphan(marker: StartedMarker, deps: ReapDeps): Promise<ReapOutcome> {
  const found = await deps.probe.describe(marker.pid);
  if (found === undefined) return { reaped: 0, leftovers: [] };
  if (Math.abs(found.startedAt - marker.startedAt) > START_TOLERANCE_MS) return { reaped: 0, leftovers: [{ pid: marker.pid, command: found.command }] };
  const members = Math.max(1, await deps.probe.groupSize(marker.pid));
  signalGroup(marker.pid, 'SIGTERM');
  if (!(await gone(marker.pid, deps, deps.graceMs))) {
    signalGroup(marker.pid, 'SIGKILL');
    await gone(marker.pid, deps, deps.graceMs);
  }
  return { reaped: members, leftovers: alive(marker.pid) ? [{ pid: marker.pid, command: found.command }] : [] };
}
