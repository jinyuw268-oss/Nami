// 登录码与桌面会话（08 第 3.1、3.2 节），加凭据的核对（3.5 的 authenticate）。配对与设备登记另成一块：
// 设备令牌的核对交给注入的 DeviceTokens（它查 SecretStore.findByDigest，03 第 9.3 节）。
import type { AuthFailure, AuthService, Clock, ConnContext, IdGenerator, Principal } from '@product/contracts';
import type { ActorRef, EpochMs, EventDraft, SessionHolder, SessionId } from '@product/protocol';
import { newToken, tokenDigest, type SecureRandom } from './tokens.js';

export const AUTH_LIMITS = Object.freeze({
  bootSecretTtlMs: 120_000,       // 3.1：从握手 ready 起 120 秒
  maxSessions: 16,                // 3.1：超过时挤掉最久没用且没开着流的
  loginFailuresPerMinute: 5,      // 3.2 第 3 条：同一地址每分钟最多 5 次失败
  endedRemembered: 256,           // 结束过的会话记住多少个，让它的令牌回 revoked 而不是 invalid
});

const LOGIN_CODE = /^lgc_[A-Za-z0-9_-]{43}$/;
const MINUTE_MS = 60_000;
const GATEWAY: ActorRef = Object.freeze({ kind: 'system', module: 'gateway' });

/** gateway 自己产生的事件（api.*、device.*）交给它；装配时接到执行记录的 append，失败由它记日志。 */
export interface GatewayRecorder { record(draft: EventDraft): void }

/** 设备令牌的核对（3.1 的“设备令牌怎么核对”）：按摘要找设备；找不到是 invalid。 */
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
  readonly #sessions = new Map<string, Session>();          // 键是令牌摘要
  readonly #ended = new Set<string>();                       // 结束过的会话的令牌摘要
  readonly #failures = new Map<string, EpochMs[]>();         // 地址 → 最近一分钟登录码失败的时间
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
    if (ctx.listener !== 'loopback') return { fail: 'wrong_listener' };   // D-01：桌面凭据只在回环监听器上有效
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

  /** 推送流要知道会话何时结束（08 第 8.3 节第 6 条）。 */
  onSessionEnded(fn: (id: SessionId, reason: SessionEnded) => void): () => void {
    this.#endListeners.add(fn);
    return () => {
      this.#endListeners.delete(fn);
    };
  }

  /** 开着流的会话不被挤掉（3.1）。 */
  streamOpened(id: SessionId): void {
    const session = this.#byId(id);
    if (session !== undefined) session.streams += 1;
  }

  streamClosed(id: SessionId): void {
    const session = this.#byId(id);
    if (session !== undefined) session.streams = Math.max(0, session.streams - 1);
  }

  /** 服务停止时所有会话作废（3.2 第 6 条）。 */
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
