// (a) Limit flow (Section 5.3 of 08, default value not known): request rate is based on a card (talk or device) and no proof of address;
// The order is also issued for a smaller barrel. The authentication failed at the address count, which is given within 30 minutes and within 60 seconds.Clock.now).
import type { EpochMs } from '@product/protocol';

interface BucketSpec { readonly perSecond: number; readonly burst: number }

export const RATE_LIMITS = Object.freeze({
  anonymous: { perSecond: 20, burst: 40 },
  device: { perSecond: 30, burst: 60 },
  desktop: { perSecond: 100, burst: 200 },
  deviceWrite: { perSecond: 5, burst: 10 },
  desktopWrite: { perSecond: 20, burst: 40 },
  authFailuresPerMinute: 30,
  authBlockMs: 60_000,
});

const MINUTE_MS = 60_000;

export type RateDecision = { ok: true } | { ok: false; retryAfterMs: number };

/** principal (a) is the identification of the session or the device; desktop For real, the desktop.*/
export interface RateSubject { readonly addr: string; readonly principal?: string; readonly desktop?: boolean }

interface Bucket { tokens: number; at: EpochMs }

const OK: RateDecision = Object.freeze({ ok: true });

export class RateLimiter {
  readonly #buckets = new Map<string, Bucket>();
  readonly #failures = new Map<string, EpochMs[]>();
  readonly #blocked = new Map<string, EpochMs>();

  request(subject: RateSubject, write: boolean, now: EpochMs): RateDecision {
    const { principal } = subject;
    if (principal === undefined) return this.#take(`a:${subject.addr}`, RATE_LIMITS.anonymous, now);
    const read = this.#take(`r:${principal}`, subject.desktop === true ? RATE_LIMITS.desktop : RATE_LIMITS.device, now);
    if (!read.ok || !write) return read;
    return this.#take(`w:${principal}`, subject.desktop === true ? RATE_LIMITS.desktopWrite : RATE_LIMITS.deviceWrite, now);
  }

  authFailed(addr: string, now: EpochMs): void {
    const recent = [...(this.#failures.get(addr) ?? []).filter((at) => now - at < MINUTE_MS), now];
    this.#failures.set(addr, recent);
    if (recent.length >= RATE_LIMITS.authFailuresPerMinute) {
      this.#blocked.set(addr, now + RATE_LIMITS.authBlockMs);
      this.#failures.delete(addr);
    }
  }

  authBlocked(addr: string, now: EpochMs): RateDecision {
    const until = this.#blocked.get(addr);
    if (until === undefined) return OK;
    if (until <= now) {
      this.#blocked.delete(addr);
      return OK;
    }
    return { ok: false, retryAfterMs: until - now };
  }

  #take(key: string, spec: BucketSpec, now: EpochMs): RateDecision {
    const previous = this.#buckets.get(key) ?? { tokens: spec.burst, at: now };
    const tokens = Math.min(spec.burst, previous.tokens + ((now - previous.at) * spec.perSecond) / 1000);
    if (tokens >= 1) {
      this.#buckets.set(key, { tokens: tokens - 1, at: now });
      return OK;
    }
    this.#buckets.set(key, { tokens, at: now });
    return { ok: false, retryAfterMs: Math.ceil(((1 - tokens) * 1000) / spec.perSecond) };
  }
}
