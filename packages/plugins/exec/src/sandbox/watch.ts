// 常驻的 sandbox-watch（06 第 4.4 节第 2 档；06b 第 6.5 节）：
// 本机服务启动时起一个 `<辅助程序> sandbox-watch`，所有运行共用；它每行打一条违规记录到标准输出，生命周期（就绪、出错）打到标准错误。
// 这里做：起它、等“就绪”、按运行标记（runId）把记录归到各次运行、噪声和硬链接的归类（watched.ts）、它自己退了就重起、停服务时收掉它。
// 只是尽力而为：机器忙时系统的日志流会整批丢记录，没有提示。所以“没收到记录”只表示没收到，不表示命令没被沙箱拦；
// 就绪不了（起不来、10 秒自测没读到、连着退出）时状态是 unavailable，装配处据此在 SandboxSupport.detection 里去掉 os_log，只剩第 1、3 档。
// 结果定下以后才到的记录交给 close(onLate)，由调用方只写事件、不转成申请。登记不靠计时器：过了迟到的窗口，下一次有记录进来或有新登记时顺手清掉。
import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';
import type { Clock, DenialRecord, Logger, WatchedDenial, WatchLifecycle } from '@product/contracts';
import { id, integer, literal, object, oneOf, parseJson, string, union, type RunId, type Schema } from '@product/protocol';
import { recordsOf, type LinkContext } from './watched.js';

/** 等“就绪”的上限：辅助程序自己 10 秒没读到自测记录就报错退出，这里再留一点余量。 */
export const DEFAULT_READY_TIMEOUT_MS = 12_000;
/** 结果定下以后，还认多久的迟到记录（F2 量过最慢约 3.3 秒）。 */
export const DEFAULT_LATE_WINDOW_MS = 5_000;
/** 正常停止时给它多久退出，之后对整个进程组发 SIGKILL。 */
export const DEFAULT_STOP_GRACE_MS = 2_000;
/** 起不来或半路退出后，最多再试几次。 */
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

/** 一次运行的记录：命令一开始就登记，结束后调 close，不要了调 release。 */
export interface RunWatch {
  /** 到现在收到的（已归类、已去噪声）。 */
  records(): DenialRecord[];
  /** 已有记录就马上给；没有就最多等 ms 毫秒，等到第一条就给。给的是到那时为止收到的全部。 */
  settle(ms: number): Promise<DenialRecord[]>;
  /** 结果定下了：之后到的交给 onLate，不再进 records()。返回到这一刻为止收到的全部（收口和登记截止是同一步，中间不漏）。 */
  close(onLate: (records: DenialRecord[]) => void): DenialRecord[];
  /** 不要了（启动失败等）：不再收，也不报迟到的。 */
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

/** 把字节流切成行；最后一行没有换行就留着等下一块。 */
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

  /** 它现在的进程号（测试和收尾用）；没有在跑为 undefined。 */
  get pid(): number | undefined {
    return this.#child?.pid;
  }

  /** 起它并等就绪；最多试 MAX_ATTEMPTS 次。一直不行：状态 unavailable（没有系统日志这一档），不抛错。 */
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

  /** 起一次：就绪返回 true；起不来、退出、等不到就绪返回 false（进程已收掉）。 */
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
      // 以 exit 为准、不等 close：它的子进程（log stream）攥着管道不放时 close 永远不来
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
        // 就绪之前退出（日志流不可用时退出码 69）：这一次不成；就绪之后退出：没在停的话重起
        if (!settled) settle(false);
        else if (wasReady && !this.#stopping) {
          this.#deps.log.warn('sandbox-watch 中途退出，重起（重起期间的记录补不回来）', { code: code ?? -1 });
          // 不等：重起在后台做，成败只改状态
          void this.#relaunch();
        }
      });
      // 不等：到点还没就绪就收掉这个进程，launchOnce 按失败返回
      void this.#deps.clock.sleep(this.#deps.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS, timeout.signal).then(() => {
        if (settled) return;
        this.#deps.log.warn('sandbox-watch 等不到就绪（自测记录没读到），收掉它');
        this.#killGroup(child);
        settle(false);
      }, (cause: unknown) => {
        // 预期失败：先就绪、退出或出错了，计时被取消；别的失败照常抛出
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

  /** 还活着的（等不到就绪的）进程收掉，等它真的退出。 */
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
      // 预期失败：它没来得及自己做进程组长，或进程组已经没了；退回对它本人发信号
      child.kill('SIGKILL');
    }
  }

  /** 停服务：对它本人发 SIGTERM，宽限到了还在就对整个进程组 SIGKILL（log stream 在它的组里，管道断了也不会自己退）。 */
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
        // 预期失败：它在宽限内退出了，计时被取消；别的失败照常抛出
        if (!grace.signal.aborted) throw cause;
        return true;
      }),
    ]);
    grace.abort();
    if (!graceful) this.#killGroup(child);
    await this.#exited;
  }

  /** 登记一次运行；要在启动命令之前登记，记录可能比 launch 返回得还早。 */
  track(runId: RunId, options: LinkContext): RunWatch {
    this.#sweep();
    const tracked: Tracked = { options, records: [], wake: new Set() };
    this.#runs.set(runId, tracked);
    return {
      records: () => [...tracked.records],
      settle: async (ms) => {
        // 它不在了（起不来、重起中）就没有可等的：马上给空，不让每条失败的命令白等 500 毫秒
        if (tracked.records.length === 0 && this.#state === 'ready') {
          const abort = new AbortController();
          await Promise.race([
            new Promise<void>((resolve) => { tracked.wake.add(resolve); }),
            this.#deps.clock.sleep(ms, abort.signal).catch((cause: unknown) => {
              // 预期失败：等到了记录，计时被取消；别的失败照常抛出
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
