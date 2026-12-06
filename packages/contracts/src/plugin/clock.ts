// Clock, random number, identification generator (02 Section 5.4): by assembly root PluginContext Injection. We'll switch to test.testkit It's...
// FakeClock, SeededRandom, SeededIds (11 § 4.2). All time out, waiting, retrying.clock.sleep Scheduled, not directly using timers (CR-08).
import type { EpochMs, Id, IdPrefix } from '@product/protocol';

export interface Clock {
  now(): EpochMs;
  /** Wait.ms milliseconds.signal, when triggered or awaiting the trigger, signal.reason Rejected (02, how does it end when you do not cancel?Node timers/promises). */
  sleep(ms: number, signal: AbortSignal): Promise<void>;
}

/** [0, 1) Number between [0, 1]*/
export interface Random { next(): number }

/** The identification format is as follows: Section 2.1: Prefix_Add 26-bit time-series code.*/
export interface IdGenerator { next<P extends IdPrefix>(prefix: P): Id<P> }
