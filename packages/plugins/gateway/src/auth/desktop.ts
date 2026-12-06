// Login code and desktop session (Section 3.1, 3.2), supported by a check (3.5)authenticate. A separate unit is added to the registration of the equipment:
// The device token checks are put in place.DeviceTokens It's checking.SecretStore.findByDigest Section 9.3)
import type { AuthFailure, AuthService, Clock, ConnContext, IdGenerator, Principal } from '@product/contracts';
import type { ActorRef, EpochMs, EventDraft, SessionHolder, SessionId } from '@product/protocol';
import { newToken, tokenDigest, type SecureRandom } from './tokens.js';

export const AUTH_LIMITS = Object.freeze({
  bootSecretTtlMs: 120_000,       // 3.1: Shake hands ready Start 120 seconds
  maxSessions: 16,                // 3.1: The longest useless and unopening crowds are over.
  loginFailuresPerMinute: 5,      // 3.2 Article 3: Failure of the same address up to five times per minute
  endedRemembered: 256,           // Remember how many of the sessions are over and let it return.revoked Not invalid
});

const LOGIN_CODE = /^lgc_[A-Za-z0-9_-]{43}$/;
const MINUTE_MS = 60_000;
const GATEWAY: ActorRef = Object.freeze({ kind: 'system', module: 'gateway' });

/** gateway The event that you created yourself (the event that you're creating)api.*, device.*) Hand it over; assembly is followed by execution record append It's a log.*/
export interface GatewayRecorder { record(draft: EventDraft): void }

/** Check of equipment tokens ( "how" for 3.1): Check the device by summary; no one found invalid. */
export interface DeviceTokens { verify(digest: string, ctx: ConnContext): Principal | AuthFailure }

export interface DesktopAuthDeps {
  readonly clock: Clock;
  readonly random: SecureRandom;
  readonly ids: IdGenerator;
  readonly record: GatewayRecorder;
  readonly devices: DeviceTokens;
}

interface LoginCode { readonly holder: SessionHolder; readonly expiresAt: EpochMs }
interface Session { readonly id: SessionId; readonly holder: SessionHolder; readonly digest: string; lastUsed: EpochMs; streams: number }

export type Exchanged = { sessionId: SessionId; token: string; holder: SessionHolder };
type SessionEnded = 'logout' | 'evicted' | 'service_stopping';

export class DesktopAuth implements Omit<AuthService, 'pairing'> {
  readonly #deps: DesktopAuthDeps;
  readonly #codes = new Map<string, LoginCode>();
  readonly #sessions = new Map<string, Session>();          // Key is the token summary
  readonly #ended = new Set<string>();                       // A token summary of the closed session
  readonly #failures = new Map<string, EpochMs[]>();         // Address. ♪ The last minute of login failed
  readonly #endListeners = new Set<(id: SessionId, reason: SessionEnded) => void>();

  constructor(deps: DesktopAuthDeps) {
    this.#deps = deps;
  }

  authenticate(bearer: string | undefined, ctx: ConnContext): Principal | AuthFailure {
    if (bearer === undefined) return { fail: 'missing' };
    if (bearer.startsWith('dvt_')) return this.#deps.devices.verify(tokenDigest(bearer), ctx);
    if (!bearer.startsWith('ses_')) return { fail: 'invalid' };
    const digest = tokenDigest(bearer);
    const session = this.#sessions.get(digest);
    if (session === undefined) return { fail: this.#ended.has(digest) ? 'revoked' : 'invalid' };
    if (ctx.listener !== 'loopback') return { fail: 'wrong_listener' };   // D-01 Desktop certificate only works on loop-based listening devices
    session.lastUsed = this.#deps.clock.now();
    return { kind: 'desktop', sessionId: session.id, holder: session.holder };
  }

  registerBootSecret(secret: string): void {
    if (!LOGIN_CODE.test(secret)) throw new Error('启动口令要是 lgc_ 加 43 个 base64url 字符（08 第 3.1 节）');
    this.#codes.set(tokenDigest(secret), { holder: 'window', expiresAt: this.#deps.clock.now() + AUTH_LIMITS.bootSecretTtlMs });
  }

  mintLoginCode(holder: SessionHolder, ttlMs: number): { code: string; expiresAt: EpochMs } {
    const code = newToken('lgc', this.#deps.random);
    const expiresAt = this.#deps.clock.now() + ttlMs;
    this.#codes.set(tokenDigest(code), { holder, expiresAt });
    return { code, expiresAt };
  }

  exchangeLoginCode(code: string, ctx: ConnContext): Exchanged | AuthFailure {
    if (ctx.listener !== 'loopback') return { fail: 'wrong_listener' };
    const now = this.#deps.clock.now();
    const recent = (this.#failures.get(ctx.remoteAddr) ?? []).filter((at) => now - at < MINUTE_MS);
    if (recent.length >= AUTH_LIMITS.loginFailuresPerMinute) return { fail: 'locked_out' };
    const digest = tokenDigest(code);
    const found = this.#codes.get(digest);
    this.#codes.delete(digest);
    if (found === undefined || found.expiresAt <= now) {
      this.#failures.set(ctx.remoteAddr, [...recent, now]);
      return { fail: found === undefined ? 'invalid' : 'expired' };
    }
    const token = newToken('ses', this.#deps.random);
    const session: Session = { id: this.#deps.ids.next('ssn'), holder: found.holder, digest: tokenDigest(token), lastUsed: now, streams: 0 };
    this.#sessions.set(session.digest, session);
    this.#deps.record.record({ type: 'api.session_created', provenance: 'observed', actor: { kind: 'user' }, scope: {}, data: { sessionId: session.id, holder: session.holder, addr: ctx.remoteAddr } });
    this.#evictOverflow();
    return { sessionId: session.id, token, holder: session.holder };
  }

  endSession(id: SessionId, reason: SessionEnded): void {
    const session = [...this.#sessions.values()].find((candidate) => candidate.id === id);
    if (session === undefined) return;
    this.#sessions.delete(session.digest);
    this.#ended.add(session.digest);
    if (this.#ended.size > AUTH_LIMITS.endedRemembered) {
      const [oldest] = this.#ended;
      if (oldest !== undefined) this.#ended.delete(oldest);
    }
    this.#deps.record.record({ type: 'api.session_ended', provenance: 'observed', actor: reason === 'logout' ? { kind: 'user' } : GATEWAY, scope: {}, data: { sessionId: id, reason } });
    for (const listener of [...this.#endListeners]) listener(id, reason);
  }

  /** The transfer is to know when the session ends (Section 8.3, Article 6).*/
  onSessionEnded(fn: (id: SessionId, reason: SessionEnded) => void): () => void {
    this.#endListeners.add(fn);
    return () => {
      this.#endListeners.delete(fn);
    };
  }

  /** Open session not to be squeezed out.*/
  streamOpened(id: SessionId): void {
    const session = this.#byId(id);
    if (session !== undefined) session.streams += 1;
  }

  streamClosed(id: SessionId): void {
    const session = this.#byId(id);
    if (session !== undefined) session.streams = Math.max(0, session.streams - 1);
  }

  /** All sessions are cancelled when service is ceased (3.2 Article 6).*/
  endAll(): void {
    for (const session of [...this.#sessions.values()]) this.endSession(session.id, 'service_stopping');
  }

  #byId(id: SessionId): Session | undefined {
    return [...this.#sessions.values()].find((candidate) => candidate.id === id);
  }

  #evictOverflow(): void {
    if (this.#sessions.size <= AUTH_LIMITS.maxSessions) return;
    const idle = [...this.#sessions.values()].filter((session) => session.streams === 0).sort((a, b) => a.lastUsed - b.lastUsed)[0];
    if (idle !== undefined) this.endSession(idle.id, 'evicted');
  }
}
