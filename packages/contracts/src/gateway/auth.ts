// 认证接口（08 第 3.5 节）：内置实现 plugins/gateway 内部用；换一个第三方 gateway 不要求实现它们（08 第 1.2、6.6 节）。
// 线上类型在 protocol：SessionHolder、ListenerKind 取自 protocol/api（G 线）。
import type { DeviceId, EpochMs, ListenerKind, PairingId, SessionHolder, SessionId } from '@product/protocol';

/** 除留在电脑上的几类外与桌面相同（08 第 6.5 节）；预留的更高范围见 08 第 11 节。 */
export type DeviceScope = 'device';

export type Principal =
  | { kind: 'desktop'; sessionId: SessionId; holder: SessionHolder }
  | { kind: 'device'; deviceId: DeviceId; scope: DeviceScope };

export interface ConnContext { listener: ListenerKind; remoteAddr: string; localAddr: string; host: string; origin?: string }

export type AuthFailure = { fail: 'missing' | 'invalid' | 'expired' | 'revoked' | 'wrong_listener' | 'locked_out' };

export interface AuthService {
  authenticate(bearer: string | undefined, ctx: ConnContext): Principal | AuthFailure;
  registerBootSecret(secret: string): void;
  mintLoginCode(holder: SessionHolder, ttlMs: number): { code: string; expiresAt: EpochMs };
  exchangeLoginCode(code: string, ctx: ConnContext): { sessionId: SessionId; token: string; holder: SessionHolder } | AuthFailure;
  endSession(id: SessionId, reason: 'logout' | 'evicted' | 'service_stopping'): void;
}

/**
 * 暂定：08 第 3.5 节把 pairing 写成 AuthService 的必填字段，只做桌面登录的实现（阶段 7 之前）给不出它。
 * 拆成两个接口，内置 gateway 按需同时实现；配对与设备登记一起到（阶段 7）。
 */
export interface PairingAuth { readonly pairing: PairingService }

export interface PairingService {
  open(): { pairingId: PairingId; code: string; expiresAt: EpochMs };
  /** 失败抛 08 第 2.3 节的错误。 */
  redeem(code: string, who: { name: string; userAgent?: string }, ctx: ConnContext): Promise<{ deviceId: DeviceId; token: string; computerName: string }>;
  decide(pairingId: PairingId, decision: 'allow' | 'deny'): void;
  cancel(pairingId: PairingId): void;
}

/**
 * 设备登记与吊销（08 第 3.4 节）。D 是 WorldState.devices 的值 DeviceState，由 device.* 事件推算，在 projection；
 * 同 Journal<S> 写成类型参数（暂定）。令牌哈希放密钥库 gateway.device.<deviceId>，核对用 SecretStore.findByDigest。
 */
export interface DeviceRegistry<D = unknown> {
  list(): D[];
  get(id: DeviceId): D | undefined;
  issue(name: string, ctx: ConnContext, pairingId: PairingId): { deviceId: DeviceId; token: string };
  rename(id: DeviceId, name: string): void;
  /** 顺序固定：先删令牌缓存和密钥库里的哈希，再写 device.revoked，最后关闭该设备所有连接。 */
  revoke(id: DeviceId, reason: 'user' | 'idle_expired' | 'self'): void;
  touch(id: DeviceId, ctx: ConnContext): void;
}
