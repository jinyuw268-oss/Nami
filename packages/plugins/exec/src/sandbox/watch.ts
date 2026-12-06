// Permanent sandbox-watch (06) Section 4.4, 2nd tranche; 06b Section 6.5:
// A `"saux-watch" is used to start this service; it records every line of violations to standard output, and hits a standard error over the life cycle (ready, error).
// Here: Start it, wait for "ready" and press the run mark.runId) to classify the records into the categories of operations, noise and hard links (watched.ts It goes back and it's back and it's taken away when the service stops.
// (b) Just try to do the best possible: the log stream of the machine's busy system is to be completely lost without hints. So "forfeiture" means nothing but confiscation, not not the order not being stopped by sandboxes;
// I can't get it up.unavailable The assembly is based on this.SandboxSupport.detection Get it out of there.os_log It's only one, three.
// We'll have the records when it's done.close (onLate) by the caller only writes events and does not convert to applications. Registration does not depend on timers: after the late window, the next time the caller is recorded or the new registration is cleared.
import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';
import type { Clock, DenialRecord, Logger, WatchedDenial, WatchLifecycle } from '@product/contracts';
import { id, integer, literal, object, oneOf, parseJson, string, union, type RunId, type Schema } from '@product/protocol';
import { recordsOf, type LinkContext } from './watched.js';

/** Wait till the "ready" cap: the auxiliary program itself gives up the wrong amount of time without reading the self-measurement record in 10 seconds.*/
export const DEFAULT_READY_TIMEOUT_MS = 12_000;
/** When the results are set, how long will it take to be late?F2 I'm gonna take it over the slowest time I can get.*/
export const DEFAULT_LATE_WINDOW_MS = 5_000;
/** How long does it have to quit when normal stops? Then it's organized for the whole process.SIGKILL. */
export const DEFAULT_STOP_GRACE_MS = 2_000;
/** I can't get up or quit half way, but try again.*/
export const MAX_ATTEMPTS = 2;

const watchedSchema: Schema<WatchedDenial> = object({
  runId: id('run'), op: oneOf(['read', 'write', 'net', 'exec']), operation: string(), target: string(), pid: integer({ min: 0 }), at: integer({ min: 0 }),
});
const lifecycleSchema: Schema<WatchLifecycle> = union(
  object({ watch: literal('ready'), logPid: integer({ min: 0 }), ms: integer({ min: 0 }) }),
  object({ watch: literal('error'), message: string() }),
);

export type WatchState = 'idle' | 'starting' | 'ready' | 'unavailable' | 'stopped';

export interface WatchDeps {
  helperPath: string;
  clock: Clock;
  log: Logger;
  readyTimeoutMs?: number;
  lateWindowMs?: number;
  stopGraceMs?: number;
}

/** Record of one operation: register at the beginning of the order and re-route after completion close Don't make any noise.release. */
export interface RunWatch {
  /** So far received (categorized, out of noise).*/
  records(): DenialRecord[];
  /** Just give it as soon as you have a record; no more, no more.ms milliseconds, and when the first one comes, it's all that's been received by then.*/
  settle(ms: number): Promise<DenialRecord[]>;
  /** It's a deal.onLate No more.records ()...return all received up to this point (the same step is taken with the closure of the registration and is not missing).*/
  close(onLate: (records: DenialRecord[]) => void): DenialRecord[];
  /** No, no, no, no, no.*/
  release(): void;
}

interface Tracked {
  options: LinkContext;
  records: DenialRecord[];
  wake: Set<() => void>;
  closedAt?: number;
  onLate?: (records: DenialRecord[]) => void;
}

type Piped = ChildProcessByStdio<null, Readable, Readable>;

/** Cut the byte stream into line; keep the next piece without a change in the last line.*/
class LineSplitter {
  readonly #decoder = new TextDecoder();
  #rest = '';

  push(bytes: Uint8Array): string[] {
    const text = this.#rest + this.#decoder.decode(bytes, { stream: true });
    const parts = text.split('\n');
    this.#rest = parts.pop() ?? '';
    return parts.filter((line) => line.trim() !== '');
  }
}

export class SandboxWatch {
  readonly #deps: WatchDeps;
  readonly #runs = new Map<RunId, Tracked>();
  #state: WatchState = 'idle';
  #child: Piped | undefined;
  #exited: Promise<void> = Promise.resolve();
  #stopping = false;

  constructor(deps: WatchDeps) {
    this.#deps = deps;
  }

  get state(): WatchState {
    return this.#state;
  }

  /** It's the current process number (test and end of the process); it's not running as undefined. */
  get pid(): number | undefined {
    return this.#child?.pid;
  }

  /** Raise it and wait; try it at the most MAX_ATTEMPTS I can't do it. State of the day.unavailable No system logs, no error.*/
  async start(): Promise<WatchState> {
    if (this.#state !== 'idle') return this.#state;
    this.#state = 'starting';
    if (await this.#launchWithRetries()) this.#state = 'ready';
    else if (!this.#stopping) {
      this.#state = 'unavailable';
      this.#deps.log.warn('sandbox-watch 起不来：这一次运行没有系统日志这一档的拦截记录（只剩系统直接报错和从输出推断）');
    }
    return this.#state;
  }

  async #launchWithRetries(): Promise<boolean> {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS && !this.#stopping; attempt += 1) {
      if (await this.#launchOnce()) return true;
      this.#deps.log.warn('sandbox-watch 没能就绪', { attempt });
    }
    return false;
  }

  /** Start once: Ready to return true; can't get up, quit, can't wait to return false Process is closed.*/
  #launchOnce(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const child = spawn(this.#deps.helperPath, ['sandbox-watch'], { stdio: ['ignore', 'pipe', 'pipe'], env: {} });
      let settled = false;
      let wasReady = false;
      const settle = (ready: boolean): void => {
        if (settled) return;
        settled = true;
        wasReady = ready;
        timeout.abort();
        resolve(ready);
      };
      const timeout = new AbortController();
      // Here.exit Yes, it does not.close: its subprocess (log stream♪ When the pipes are still running ♪close Never.
      const exited = new Promise<void>((done) => {
        child.once('exit', () => {
          child.stdout.destroy();
          child.stderr.destroy();
          done();
        });
      });
      this.#child = child;
      this.#exited = exited;
      const records = new LineSplitter();
      const lifecycle = new LineSplitter();
      child.stdout.on('data', (chunk: Uint8Array) => { for (const line of records.push(chunk)) this.#ingest(line); });
      child.stderr.on('data', (chunk: Uint8Array) => {
        for (const line of lifecycle.push(chunk)) {
          const checked = parseJson(line, lifecycleSchema);
          if (!checked.ok) continue;
          if (checked.value.watch === 'ready') settle(true);
          else this.#deps.log.warn('sandbox-watch 报告日志流不可用', { message: checked.value.message });
        }
      });
      child.once('error', (error) => {
        this.#deps.log.warn('sandbox-watch 没能启动', { reason: error.message });
        settle(false);
      });
      child.once('exit', (code) => {
        if (this.#child === child) this.#child = undefined;
        // Exit before readiness (exit code 69 when log stream is not available): Not this time; exit after readiness: re-start if not stopped
        if (!settled) settle(false);
        else if (wasReady && !this.#stopping) {
          this.#deps.log.warn('sandbox-watch 中途退出，重起（重起期间的记录补不回来）', { code: code ?? -1 });
          // Different: Restarting in the backstage, and only change in the state of success.
          void this.#relaunch();
        }
      });
      // The process is not yet ready, but it is not yet ready to be completed.launchOnce Press Failed Back
      void this.#deps.clock.sleep(this.#deps.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS, timeout.signal).then(() => {
        if (settled) return;
        this.#deps.log.warn('sandbox-watch 等不到就绪（自测记录没读到），收掉它');
        this.#killGroup(child);
        settle(false);
      }, (cause: unknown) => {
        // Expected failure: pre-ready, exit or error, timed off; other failures dropped as usual
        if (!timeout.signal.aborted) throw cause;
      });
    }).then(async (ready) => {
      if (!ready) await this.#reap();
      return ready;
    });
  }

  async #relaunch(): Promise<void> {
    if (this.#state === 'ready') this.#state = 'starting';
    const ready = await this.#launchWithRetries();
    if (this.#stopping) return;
    this.#state = ready ? 'ready' : 'unavailable';
    if (!ready) this.#deps.log.warn('sandbox-watch 重起不了：之后的运行没有系统日志这一档的拦截记录');
  }

  /** The process is still alive, and it's gone.*/
  async #reap(): Promise<void> {
    const child = this.#child;
    if (child !== undefined) this.#killGroup(child);
    await this.#exited;
  }

  #killGroup(child: Piped): void {
    const pid = child.pid;
    if (pid === undefined) return;
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      // Expected failure: it could not have been a process leader or a process team; it sent back a signal to itself.
      child.kill('SIGKILL');
    }
  }

  /** Interrupted: for the person.SIGTERM It's still the whole process group.SIGKILL (log stream In its group, the pipe is broken and it won't go back.*/
  async stop(): Promise<void> {
    this.#stopping = true;
    this.#state = 'stopped';
    const child = this.#child;
    if (child === undefined) {
      await this.#exited;
      return;
    }
    child.kill('SIGTERM');
    const grace = new AbortController();
    const graceful = await Promise.race([
      this.#exited.then(() => true),
      this.#deps.clock.sleep(this.#deps.stopGraceMs ?? DEFAULT_STOP_GRACE_MS, grace.signal).then(() => false, (cause: unknown) => {
        // Expected failure: it exited within grace and was cancelled; other failures were dropped as usual
        if (!grace.signal.aborted) throw cause;
        return true;
      }),
    ]);
    grace.abort();
    if (!graceful) this.#killGroup(child);
    await this.#exited;
  }

  /** Register one run; register before start-up order, record may be compared launch It's early to return.*/
  track(runId: RunId, options: LinkContext): RunWatch {
    this.#sweep();
    const tracked: Tracked = { options, records: [], wake: new Set() };
    this.#runs.set(runId, tracked);
    return {
      records: () => [...tracked.records],
      settle: async (ms) => {
        // It's gone. It's not gonna wait: empty now, so every failed order is not gonna wait 500 milliseconds.
        if (tracked.records.length === 0 && this.#state === 'ready') {
          const abort = new AbortController();
          await Promise.race([
            new Promise<void>((resolve) => { tracked.wake.add(resolve); }),
            this.#deps.clock.sleep(ms, abort.signal).catch((cause: unknown) => {
              // Expected failure: when the record is reached, the timing is cancelled; other failures are thrown out as usual
              if (!abort.signal.aborted) throw cause;
            }),
          ]);
          abort.abort();
        }
        return [...tracked.records];
      },
      close: (onLate) => {
        tracked.closedAt = this.#deps.clock.now();
        tracked.onLate = onLate;
        return [...tracked.records];
      },
      release: () => { this.#runs.delete(runId); },
    };
  }

  #sweep(): void {
    const now = this.#deps.clock.now();
    const window = this.#deps.lateWindowMs ?? DEFAULT_LATE_WINDOW_MS;
    for (const [runId, tracked] of this.#runs) {
      if (tracked.closedAt !== undefined && now - tracked.closedAt > window) this.#runs.delete(runId);
    }
  }

  #ingest(line: string): void {
    const checked = parseJson(line, watchedSchema);
    if (!checked.ok) return;
    this.#sweep();
    const tracked = this.#runs.get(checked.value.runId);
    if (tracked === undefined) return;
    const records = recordsOf(checked.value, tracked.options);
    if (records.length === 0) return;
    if (tracked.closedAt === undefined) {
      tracked.records.push(...records);
      for (const wake of tracked.wake) wake();
      tracked.wake.clear();
      return;
    }
    try {
      tracked.onLate?.(records);
    } catch (error) {
      this.#deps.log.error('迟到的拦截记录没能交给事件写入', { reason: error instanceof Error ? error.message : String(error) });
    }
  }
}
