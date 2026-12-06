// Pipe 6 "Enforce" (04 § 5.3 § 6 § 5.5): Press Tool.timeoutMs Timed; stopped, taken over, timed out.Tool.interrupt Processing:
// abort The government has been working on the issue of the use of the Internet.finish Wait until it's done; wait five seconds, not until it's over, and it's "I don't know if I'm done."
import type { Clock, Tool, ToolExecContext, ToolOutcome } from '@product/contracts';
import type { FileEffect, ReapedLeftovers } from '@product/protocol';

/** Maximum end of tool after interruption (04 Section 5.5).*/
export const INTERRUPT_GRACE_MS = 5000;

/** Give it to the pipe.AbortSignal.reason Could be these, or...SERVICE_STOPPING; other values are equal stop. */
export type StopReason = 'stop' | 'paused' | 'takeover' | 'urgent_instruction';

export function stopReasonOf(signal: AbortSignal): StopReason {
  const reason: unknown = signal.reason;
  return reason === 'paused' || reason === 'takeover' || reason === 'urgent_instruction' ? reason : 'stop';
}

/** Reason for the circuital suspension of pipe lines when this service is to stop: only the call that is approved will not wait, not write; the same is the same elsewhere stop. */
export const SERVICE_STOPPING = 'service_stopping';

export function serviceStopping(signal: AbortSignal): boolean {
  return signal.aborted && signal.reason === SERVICE_STOPPING;
}

export type ExecEnd =
  | { kind: 'outcome'; outcome: ToolOutcome; durationMs: number }
  | ({
    kind: 'interrupted'; error: { kind: 'timeout' | 'cancelled' | 'exception'; message: string };
    cause?: 'stop' | 'timeout' | 'takeover' | 'urgent_instruction'; outcome: 'not_done' | 'partial' | 'unknown';
    effects?: FileEffect[]; effectsComplete?: boolean; durationMs: number;
  } & ReapedLeftovers);

type Settled = { ok: true; outcome: ToolOutcome } | { ok: false; error: unknown };

export async function executeTool(
  tool: Tool, args: unknown, ctx: Omit<ToolExecContext, 'signal'>, signal: AbortSignal, clock: Clock, graceMs = INTERRUPT_GRACE_MS,
): Promise<ExecEnd> {
  const started = clock.now();
  const took = (): number => Math.max(0, clock.now() - started);
  const toolStop = new AbortController();
  const timers = new AbortController();
  const limit = tool.timeoutFor?.(args) ?? tool.timeoutMs;
  let fire: (reason: 'timeout' | StopReason) => void = () => undefined;
  const interrupted = new Promise<'timeout' | StopReason>((resolve) => { fire = resolve; });
  const onAbort = (): void => fire(stopReasonOf(signal));
  if (signal.aborted) onAbort();
  else signal.addEventListener('abort', onAbort, { once: true });
  timers.signal.addEventListener('abort', () => signal.removeEventListener('abort', onAbort), { once: true });
  const timer = new PausableTimer(clock, limit, timers.signal, () => fire('timeout'));
  const running: Promise<Settled> = Promise.resolve()
    .then(() => tool.execute(args, { ...ctx, signal: toolStop.signal, holdTimeout: () => timer.hold() }))
    .then((outcome): Settled => ({ ok: true, outcome }), (error: unknown): Settled => ({ ok: false, error }));
  try {
    const first = await Promise.race([running, interrupted]);
    if (typeof first !== 'string') return settledEnd(first, took());
    const cause = first === 'paused' ? 'stop' : first;
    if (tool.interrupt === 'abort') toolStop.abort(cause);
    const grace = clock.sleep(graceMs, timers.signal).then(() => null, () => null);
    const late = await Promise.race([running, grace]);
    if (late === null) toolStop.abort(cause);
    const errorKind = cause === 'timeout' ? 'timeout' : 'cancelled';
    const message = cause === 'timeout' ? `超过 ${limit} 毫秒没做完` : '被打断';
    if (late === null) return { kind: 'interrupted', error: { kind: errorKind, message: `${message}，再等 ${graceMs} 毫秒仍没结束` }, cause, outcome: 'unknown', durationMs: took() };
    if (tool.interrupt === 'finish') return settledEnd(late, took());
    if (!late.ok) return { kind: 'interrupted', error: { kind: errorKind, message }, cause, outcome: 'unknown', durationMs: took() };
    const { effects = [], effectsComplete, reaped, leftovers } = late.outcome;
    return {
      kind: 'interrupted', error: { kind: errorKind, message }, cause, outcome: effects.length > 0 ? 'partial' : 'not_done',
      effects, effectsComplete, durationMs: took(),
      ...(reaped === undefined ? {} : { reaped }), ...(leftovers === undefined ? {} : { leftovers }),
    };
  } finally {
    timers.abort('done');
  }
}

function settledEnd(settled: Settled, durationMs: number): ExecEnd {
  if (settled.ok) return { kind: 'outcome', outcome: settled.outcome, durationMs };
  const message = settled.error instanceof Error ? settled.error.message : String(settled.error);
  return { kind: 'interrupted', error: { kind: 'exception', message }, outcome: 'unknown', durationMs };
}

/**
 * The tool's timeout (04 Section 5.5): hold Stop the watch and return to the function and then count the rest of the time.
 * At the same time, when several places are hung up, the last place is restored before then; the resumption function is only recognized as first called (tentative).
*/
class PausableTimer {
  readonly #clock: Clock;
  readonly #done: AbortSignal;
  readonly #onDue: () => void;
  #remaining: number;
  #since = 0;
  #holds = 0;
  #run: AbortController | undefined;

  constructor(clock: Clock, ms: number, done: AbortSignal, onDue: () => void) {
    this.#clock = clock;
    this.#done = done;
    this.#onDue = onDue;
    this.#remaining = ms;
    done.addEventListener('abort', () => this.#run?.abort('done'), { once: true });
    this.#start();
  }

  hold(): () => void {
    this.#holds += 1;
    if (this.#holds === 1 && this.#run !== undefined) {
      this.#remaining = Math.max(0, this.#remaining - (this.#clock.now() - this.#since));
      this.#run.abort('hold');
      this.#run = undefined;
    }
    let resumed = false;
    return () => {
      if (resumed) return;
      resumed = true;
      this.#holds -= 1;
      if (this.#holds === 0) this.#start();
    };
  }

  #start(): void {
    if (this.#done.aborted) return;
    const run = new AbortController();
    this.#run = run;
    this.#since = this.#clock.now();
    // Different: point only triggers onDue;stop watch or close off, and the failure branch swallows off.
    void this.#clock.sleep(this.#remaining, run.signal).then(() => this.#onDue(), () => 'cleared');
  }
}
