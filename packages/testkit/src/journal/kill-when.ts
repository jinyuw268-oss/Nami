// killWhen (match, target (11) Section 7.1, 7.2 "Processed Killed": Tests are read-only on the fact-based database (see also section 7.1, 7.2).WAL You can read it with your own service.
// Target process development SIGKILL or SIGTERM.testkit No dependent journal (Stector round four): Readers are sent in from tests, real run time.journal It's...openFactsReader;
// All we need is an incident.seq and type...the round of questioning.Clock.sleep (CR-08), T3a Use FakeClock Push.
import type { Clock } from '@product/contracts';

export interface WatchedEvent { readonly seq: number; readonly type: string }

export type FactsRow<E> = { seq: number; event: { ok: true; value: E } | { ok: false; issues: readonly { path: string; message: string }[] } };

/** journal It's...FactsReader Meet this shape.*/
export interface FactsSource<E> {
  read(range: { afterSeq: number; limit: number }): readonly FactsRow<E>[];
  close(): void;
}

export interface KillTarget { kill(signal: NodeJS.Signals): boolean }

export interface KillWhenOptions<E> {
  /** Turn on the reader; drop the error (if the fact file is not created) and try again in the next round.*/
  open(): FactsSource<E>;
  clock: Clock;
  signal?: 'SIGKILL' | 'SIGTERM';
  /** Just look at the events after this serial number, and then you're gonna start over.*/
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
 * Read the batch. Throw it wrong when it's not read.undefined, the next round is reopened;
 * It's a mistake to throw it once it's read.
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

/** Turn back the match after sending the signal; refuse to send the signal for cancellation.*/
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
