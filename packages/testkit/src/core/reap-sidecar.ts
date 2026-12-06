// 测试进程外面的收尾（架构师 2026-12-03）。
// 自己单独一个进程组：测试进程被杀掉时，管道一断就来收它记下的子进程。
// 先对进程组发 SIGTERM（组号如果就是测试进程自己的，只发到这个进程号，免得把测试一起杀掉），
// 宽限过后还在就 SIGKILL。锁一直不放的也会被强杀，不是把错误盖住。
// packages 里不能用 setTimeout（CR-08），宽限用 Atomics.wait 的超时，不读时钟。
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
    // 预期失败：进程已经不在，ps 以非 0 退出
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
  // 分离后退出的进程会留下僵尸；它已经结束，不能因为进程号还查得到就再发信号。
  const command = psField(pid, 'command');
  const pgid = numeric(psField(pid, 'pgid'));
  // 进程号会被系统很快复用。命令和进程组同时没变，才算还是刚才登记的那个。
  if (stat === undefined || command === undefined || pgid === undefined || !/^[SRITU]/.test(stat) || stat.includes('E')
    || command !== info.command || pgid !== info.pgid) {
    tracked.delete(pid);
    return false;
  }
  return true;
}

function signal(pid: number, name: NodeJS.Signals): void {
  const pgid = numeric(psField(pid, 'pgid'));
  // 子进程没离开测试进程的组时，对组发信号会把测试自己杀掉。这种只打这个进程号。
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
  // 按次数等，不按累计时间减。系统时钟前跳时，按时间减会把宽限直接跳过。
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
    // 预期失败：测试进程结束并关闭了管道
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
