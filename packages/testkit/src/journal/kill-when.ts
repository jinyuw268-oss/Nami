// killWhen(match, target)（11 第 7.1、7.2 节“进程被杀”）：测试只读地盯着事实库（WAL 下可与本机服务并发读），看到匹配的事件就给
// 目标进程发 SIGKILL 或 SIGTERM。testkit 不依赖 journal（架构师第四轮）：读取器由测试传进来，真跑时传 journal 的 openFactsReader；
// 这里只要求事件有 seq 和 type。轮询经 Clock.sleep（CR-08），T3a 用 FakeClock 推进。
import type { Clock } from '@product/contracts';

export interface WatchedEvent { readonly seq: number; readonly type: string }

export type FactsRow<E> = { seq: number; event: { ok: true; value: E } | { ok: false; issues: readonly { path: string; message: string }[] } };

/** journal 的 FactsReader 满足这个形状。 */
export interface FactsSource<E> {
  read(range: { afterSeq: number; limit: number }): readonly FactsRow<E>[];
  close(): void;
}

export interface KillTarget { kill(signal: NodeJS.Signals): boolean }

export interface KillWhenOptions<E> {
  /** 打开读取器；抛错（如事实文件还没建出来）就下一轮再试。 */
  open(): FactsSource<E>;
  clock: Clock;
  signal?: 'SIGKILL' | 'SIGTERM';
  /** 只看这个序号之后的事件，默认从头。 */
  afterSeq?: number;
  intervalMs?: number;
  abort?: AbortSignal;
}

const BATCH = 500;

function tryOpen<E>(open: () => FactsSource<E>): FactsSource<E> | undefined {
  try {
    return open();
  } catch (error) {
    if (error instanceof Error) return undefined;
    throw error;
  }
}

/**
 * 读一批。还没读通过时抛错（事实文件在、表还没建好）当作没准备好：关掉读取器、交回 undefined，下一轮重开；
 * 读通过一次以后再抛就是真出错了，照抛。
 */
function tryRead<E>(source: FactsSource<E>, after: number, ready: boolean): readonly FactsRow<E>[] | undefined {
  try {
    return source.read({ afterSeq: after, limit: BATCH });
  } catch (error) {
    if (ready || !(error instanceof Error)) throw error;
    source.close();
    return undefined;
  }
}

/** 发出信号后交回匹配的那条事件；取消时以取消原因拒绝，不发信号。 */
export async function killWhen<E extends WatchedEvent>(match: string | ((event: E) => boolean), target: KillTarget, options: KillWhenOptions<E>): Promise<E> {
  const matches = typeof match === 'string' ? (event: E): boolean => event.type === match : match;
  const abort = options.abort ?? new AbortController().signal;
  let after = options.afterSeq ?? 0;
  let source: FactsSource<E> | undefined;
  let ready = false;
  try {
    for (;;) {
      abort.throwIfAborted();
      source ??= tryOpen(options.open);
      for (;;) {
        const batch = source === undefined ? [] : tryRead(source, after, ready);
        if (batch === undefined) {
          source = undefined;
          break;
        }
        ready ||= source !== undefined;
        if (batch.length === 0) break;
        for (const row of batch) {
          if (!row.event.ok) throw new Error(`killWhen 读到第 ${row.seq} 条还原不成事件：${row.event.issues.map((issue) => `${issue.path}：${issue.message}`).join('；')}`);
          after = row.seq;
          if (matches(row.event.value)) {
            target.kill(options.signal ?? 'SIGKILL');
            return row.event.value;
          }
        }
      }
      await options.clock.sleep(options.intervalMs ?? 10, abort);
    }
  } finally {
    source?.close();
  }
}
