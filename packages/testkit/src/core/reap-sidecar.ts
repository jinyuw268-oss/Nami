// End of the test process (architect 2026-12-03).
// A single process team: When the test process is killed, the pipe comes to capture the subprocess it records.
// Start with the process.SIGTERM (If the group number is the test process itself, only the process number will be sent to prevent the test being killed together.)
// It's still there after the grace.SIGKILL The locks are always gonna be killed, not covered in mistakes.
// packages It's not working.setTimeout (CR-08),Way-to-Restrict Atomics.wait Timeout, no reading clocks.
import { execFileSync } from 'node:child_process';
import * as nodeProcess from 'node:process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const GRACE_MS = 500;
const STEP_MS = 50;

interface Tracked { command: string; pgid: number }

const tracked = new Map<number, Tracked>();

function isErrno(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code;
}

function psField(pid: number, field: 'pgid' | 'command' | 'state'): string | undefined {
  try {
    const text = execFileSync('/bin/ps', ['-p', String(pid), '-o', `${field}=`], { encoding: 'utf8' }).trim();
    return text === '' ? undefined : text;
  } catch (error) {
    // The process is no longer in place, and the process is not in place.ps Quit as Not 0
    if (error instanceof Error && 'status' in error && typeof error.status === 'number') return undefined;
    throw error;
  }
}

function numeric(text: string | undefined): number | undefined {
  if (text === undefined) return undefined;
  const value = Number(text);
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

const parentPgid = numeric(psField(process.ppid, 'pgid'));
const selfPgid = numeric(psField(process.pid, 'pgid'));

function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function still(pid: number): boolean {
  const info = tracked.get(pid);
  if (info === undefined) return false;
  const stat = psField(pid, 'state');
  // The process that exits after separation leaves a zombie; it's over, and it can't send a signal because the process number is still there.
  const command = psField(pid, 'command');
  const pgid = numeric(psField(pid, 'pgid'));
  // Process numbers will be re-used soon. The orders and process groups will remain the same.
  if (stat === undefined || command === undefined || pgid === undefined || !/^[SRITU]/.test(stat) || stat.includes('E')
    || command !== info.command || pgid !== info.pgid) {
    tracked.delete(pid);
    return false;
  }
  return true;
}

function signal(pid: number, name: NodeJS.Signals): void {
  const pgid = numeric(psField(pid, 'pgid'));
  // When the subprocesses do not leave the group of the test process, the signal to the group will kill itself. This is the process number.
  const group = pgid !== undefined && parentPgid !== undefined && selfPgid !== undefined
    && pgid > 1 && pgid !== parentPgid && pgid !== selfPgid;
  try {
    process.kill(group ? -pgid : pid, name);
  } catch (error) {
    if (isErrno(error, 'ESRCH')) return;
    throw error;
  }
}

function reapList(pids: readonly number[]): void {
  for (const pid of pids) {
    if (still(pid)) signal(pid, 'SIGTERM');
  }
  // The number of times, not the cumulative time. When the system clock jumps, the time limit is directly passed.
  for (let step = 0; step < GRACE_MS / STEP_MS && pids.some((pid) => still(pid)); step += 1) {
    pause(STEP_MS);
  }
  for (const pid of pids) {
    if (still(pid)) signal(pid, 'SIGKILL');
    tracked.delete(pid);
  }
}

function remember(pid: number): boolean {
  const command = Number.isInteger(pid) && pid > 1 ? psField(pid, 'command') : undefined;
  const pgid = numeric(psField(pid, 'pgid'));
  if (command === undefined || pgid === undefined) return false;
  tracked.set(pid, { command, pgid });
  return true;
}

function onLine(line: string, reply: (text: string) => void): void {
  const [op, ...rest] = line.split('\t');
  if (op === 'track') {
    const pid = Number(rest[0]);
    reply(remember(pid) ? `tracked\t${pid}` : `gone\t${rest[0] ?? ''}`);
    return;
  }
  if (op === 'reap') {
    const pids = rest.map(Number).filter((pid) => Number.isInteger(pid) && pid > 1);
    for (const pid of pids) remember(pid);
    reapList(pids);
    reply('reaped');
  }
}

function stream(source: NodeJS.Process, name: 'stdin' | 'stdout'): NodeJS.ReadableStream | NodeJS.WritableStream {
  const fields: Record<'stdin' | 'stdout', NodeJS.ReadableStream | NodeJS.WritableStream> = source;
  return fields[name];
}

function main(): void {
  const io = {
    input: stream(nodeProcess, 'stdin') as NodeJS.ReadableStream,
    output: stream(nodeProcess, 'stdout') as NodeJS.WritableStream,
  };
  io.output.on('error', (error: NodeJS.ErrnoException) => {
    // Expected failure: testing process completed and pipeline closed
    if (error.code !== 'EPIPE') throw error;
  });
  const input = createInterface({ input: io.input });
  const reply = (text: string): void => {
    io.output.write(`${text}\n`);
  };
  input.on('line', (line) => onLine(line, reply));
  input.on('close', () => {
    reapList([...tracked.keys()]);
    process.exit(0);
  });
  reply('ready');
}

const entry = process.argv[1];
if (entry !== undefined && path.resolve(entry) === fileURLToPath(import.meta.url)) main();
