// The server time estimate (07 Section 3.5). All time count in the interface (" 8 seconds" and 8 minutes after the refusal to process) is based on the server time: now= Local time + time difference.
// The time difference is the nearest 30 seconds.hello, heartbeat The maximum value of the frame "server time - local time at the time of receipt" (network delay only makes the time of receipt older);
// The new estimate is less than 250 ms to avoid the number jumping back and forth; now Never backsliding. When it's broken, now Stop (12.1) and reconnect and go.
// Qualified (07, two sentences of Section 3.5 clashed in three seconds before the break: one larger in the "last frame server time" and "the maximum value given out" priority.
// This document does not read any clocks: local time is transmitted by the caller (CR-08)...hushback (hello.clock Yes replay_check) with phase 3 P3-02 Now it's only a double.
import type { EpochMs } from '@product/protocol';

export const OFFSET_WINDOW_MS = 30_000;
export const OFFSET_HYSTERESIS_MS = 250;

export interface ServerClock {
  /** hello, heartbeat Frames arrive at the tone: the time the server writes in the frame, and the time the local time of receipt of it.*/
  observe(serverTime: EpochMs, localNow: EpochMs): void;
  /** Estimated server time; no backsliding; stop when off.*/
  now(localNow: EpochMs): EpochMs;
  /** Disconnect: lastFrameAt Last time you received a frame of server time, you'd have to take it and stop at the moment.*/
  freeze(lastFrameAt: EpochMs | undefined, localNow: EpochMs): void;
  thaw(): void;
  readonly offsetMs: number;
  readonly frozen: boolean;
}

interface Sample { readonly at: EpochMs; readonly diff: number }

export function createServerClock(): ServerClock {
  let samples: Sample[] = [];
  let offset: number | undefined;
  let floor = Number.NEGATIVE_INFINITY;
  let frozenAt: EpochMs | undefined;

  const estimate = (localNow: EpochMs): EpochMs => localNow + (offset ?? 0);

  return {
    observe(serverTime, localNow) {
      samples = samples.filter((sample) => localNow - sample.at <= OFFSET_WINDOW_MS);
      samples.push({ at: localNow, diff: serverTime - localNow });
      const best = Math.max(...samples.map((sample) => sample.diff));
      if (offset === undefined || Math.abs(best - offset) >= OFFSET_HYSTERESIS_MS) offset = best;
    },
    now(localNow) {
      if (frozenAt !== undefined) return frozenAt;
      // (a) No server time has been received: no basis, no local time, no no no backsliding floor;
      // Otherwise, local time is up late, the floor is up on local time, and then estimates never catch up with the server.
      if (offset === undefined) return localNow;
      floor = Math.max(floor, estimate(localNow));
      return floor;
    },
    freeze(lastFrameAt, localNow) {
      if (frozenAt !== undefined) return;
      frozenAt = Math.max(floor, lastFrameAt ?? estimate(localNow));
      floor = frozenAt;
    },
    thaw() {
      frozenAt = undefined;
    },
    get offsetMs() {
      return offset ?? 0;
    },
    get frozen() {
      return frozenAt !== undefined;
    },
  };
}
