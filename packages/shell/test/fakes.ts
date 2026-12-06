// The false reliance on the shell test: a manual advance clock timer, a script-based "in-service" process, a memory log.
// Do not count on real processes, do not open windows, do not play dialogue boxes (mission requirement: no real system interface in automatic testing).
import { encodePipeLine, parseShellToServiceLine, type ServiceToShell, type ShellToService } from '@product/protocol';
import type { Clock, ExitInfo, LaunchSpec, ProcessHandlers, ServiceLauncher, ServiceProcess, ShellLog, TimerId, Timers } from '../src/deps.js';

export class TestTime implements Clock, Timers {
  #now: number;
  #next = 1;
  #timers = new Map<TimerId, { due: number; fn: () => void }>();

  constructor(start = 1_790_000_000_000) {
    this.#now = start;
  }

  now(): number { return this.#now; }
  set(fn: () => void, ms: number): TimerId {
    const id = this.#next;
    this.#next += 1;
    this.#timers.set(id, { due: this.#now + ms, fn });
    return id;
  }
  clear(id: TimerId): void { this.#timers.delete(id); }
  get pending(): number { return this.#timers.size; }

  /** Move forward.ms ms, the timer that expires in transit is activated by the due date (when triggered)now It's the due date.*/
  advance(ms: number): void {
    const target = this.#now + ms;
    for (;;) {
      let nextId: TimerId | undefined;
      let nextDue = Infinity;
      for (const [id, timer] of this.#timers) {
        if (timer.due <= target && timer.due < nextDue) {
          nextDue = timer.due;
          nextId = id;
        }
      }
      if (nextId === undefined) break;
      const timer = this.#timers.get(nextId);
      this.#timers.delete(nextId);
      this.#now = nextDue;
      timer?.fn();
    }
    this.#now = target;
  }
}

export class MemoryLog implements ShellLog {
  readonly lines: string[] = [];
  info(message: string): void { this.lines.push(`info ${message}`); }
  warn(message: string): void { this.lines.push(`warn ${message}`); }
  error(message: string): void { this.lines.push(`error ${message}`); }
  get text(): string { return this.lines.join('\n'); }
}

export class FakeProcess implements ServiceProcess {
  readonly written: string[] = [];
  readonly kills: string[] = [];
  readonly pid = 4242;
  stdinOpen = true;
  readonly spec: LaunchSpec;
  readonly #handlers: ProcessHandlers;

  constructor(spec: LaunchSpec, handlers: ProcessHandlers) {
    this.spec = spec;
    this.#handlers = handlers;
  }

  writeLine(line: string): boolean {
    if (!this.stdinOpen) return false;
    this.written.push(line);
    return true;
  }
  kill(signal: 'SIGTERM' | 'SIGKILL'): void {
    this.kills.push(signal);
    if (signal === 'SIGKILL') this.exit({ code: null, signal });
  }

  /** Give the service to the shell.*/
  say(message: ServiceToShell): void { this.#handlers.onStdout(encodePipeLine(message)); }
  rawOut(text: string): void { this.#handlers.onStdout(text); }
  err(text: string): void { this.#handlers.onStderr(text); }
  exit(info: ExitInfo): void { this.#handlers.onExit(info); }
  failToStart(message: string): void { this.#handlers.onError(message); }
  get sent(): ShellToService[] {
    return this.written.map((line) => {
      const parsed = parseShellToServiceLine(line);
      if (!parsed.ok) throw new Error(`外壳写出了不合格的一行：${parsed.issues.map((issue) => issue.message).join('；')}`);
      return parsed.value;
    });
  }
}

export class FakeLauncher implements ServiceLauncher {
  readonly processes: FakeProcess[] = [];
  launch(spec: LaunchSpec, handlers: ProcessHandlers): ServiceProcess {
    const process = new FakeProcess(spec, handlers);
    this.processes.push(process);
    return process;
  }
  get last(): FakeProcess {
    const process = this.processes.at(-1);
    if (process === undefined) throw new Error('还没有启动过进程');
    return process;
  }
}

export const READY = { type: 'ready', v: 1, apiVersion: 1, port: 40123, pid: 4243, mode: 'desktop', startedAt: 1_790_000_000_000 } as const satisfies ServiceToShell;
