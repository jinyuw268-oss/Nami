// (f) The packaging process is not followed by subsequent rehabilitation (06 Section 4.5 5 steps; 06b Section 6.4:
// The "started" marker indicates that the target has been up, and the packaging process has not been successful: the target is running as an orphan. Before we take it away, check two things.
// The process number in the tag is still alive, and the start time and the markings are still alive.startedAt Yes.
// I'm not gonna kill you.leftovers. Process count of process to be taken away reaped.
// The system's got it all.ps (This machine does not read the core's own schedule); in exchange for the core.ProcessProbe.
import { execFile } from 'node:child_process';
import type { Clock, StartedMarker } from '@product/contracts';
import type { EpochMs } from '@product/protocol';

/** The maximum number of milliseconds from the start time and process actually started in the tag is correct: ps The run time is only the accuracy of the second plus the order of the time taken.*/
export const START_TOLERANCE_MS = 3000;
/** How often do you see the group when you're done?*/
export const REAP_POLL_MS = 50;

export interface ProcessDescription { startedAt: EpochMs; command: string }

export interface ProcessProbe {
  /** Process of the process number: start-up time and command line; no more undefined. */
  describe(pid: number): Promise<ProcessDescription | undefined>;
  /** There are several processes in the process group.pid). */
  groupSize(pgid: number): Promise<number>;
}

export interface ReapOutcome { reaped: number; leftovers: { pid: number; command: string }[] }

function run(command: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(command, args, { env: { LC_ALL: 'C' }, encoding: 'utf8' }, (error, stdout) => {
      // Expected failure: ps Exit with non-zero code when there is no process; output is empty and no
      resolve(error === null ? stdout : '');
    });
  });
}

/** ps It's...etime[D-:] Minutes: seconds, in exchange for seconds; not recognized undefined. */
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
    // Expected failure: ESRCH It's the process that's gone.EPERM It's the process, but it's not ours.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {
    // Expected failure: the group is gone; it returns to the process itself (it does nothing without it)
    try {
      process.kill(pid, signal);
    } catch {
      // Expected failure: process is gone
      return;
    }
  }
}

export interface ReapDeps { probe: ProcessProbe; clock: Clock; graceMs: number }

/** Returning without the group; every second REAP_POLL_MS Look at this. Here.budgetMs I'm still here.false. */
async function gone(pid: number, deps: ReapDeps, budgetMs: number): Promise<boolean> {
  for (let waited = 0; waited <= budgetMs; waited += REAP_POLL_MS) {
    if (!alive(pid)) return true;
    await deps.clock.sleep(REAP_POLL_MS, new AbortController().signal);
  }
  return !alive(pid);
}

/** Check mark group: Process numbers match; no more; no more; no more than in the list leftovers Don't kill.*/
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
