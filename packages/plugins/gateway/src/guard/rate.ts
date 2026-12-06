// 限流（08 第 5.3 节，默认值未实测）：请求率用令牌桶，按凭据（会话或设备）算，没有凭据的按地址算；
// 写命令另有一只更小的桶。认证失败按地址计，一分钟 30 次后这个地址 60 秒内一律 429。时间由调用方给（Clock.now）。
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

/** principal 是会话或设备的标识；desktop 为真时按桌面的额度。 */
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
