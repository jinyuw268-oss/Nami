// Authentication interface (08 Section 3.5): built-in plugins/gateway internal;for a third party gateway No requirement to fulfil them (Section 1.2, 6.6).
// Line type in protocol: SessionHolder, ListenerKind From protocol/api (G Lines)
import type { DeviceId, EpochMs, ListenerKind, PairingId, SessionHolder, SessionId } from '@product/protocol';

/** The same as desktop except for the categories left on the computer (Section 6.5 of 08); for a higher range reserved, see Section 11.*/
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
 * tentatively:08 Section 3.5 will read pairing Written AuthService, and then click the,Only desktop login realization(Phase 7 Before)I can't give it to you..
 * Split into two interfaces, built in.gateway Simultaneously, as required; pairing with equipment registration (phase 7).
 */
export interface PairingAuth { readonly pairing: PairingService }

export interface PairingService {
  open(): { pairingId: PairingId; code: string; expiresAt: EpochMs };
  /** Failed to throw 08 Section 2.3 error.*/
  redeem(code: string, who: { name: string; userAgent?: string }, ctx: ConnContext): Promise<{ deviceId: DeviceId; token: string; computerName: string }>;
  decide(pairingId: PairingId, decision: 'allow' | 'deny'): void;
  cancel(pairingId: PairingId): void;
}

/**
 * Equipment registration and cancellation (Section 3.4.08).D Yes.WorldState.devices Value DeviceState by device.:: Projection of events, in projection;
 * Same Journal<S> Write Type Parameters (tentative). Assign Hash Key Library gateway.device.<deviceId>, check SecretStore.findByDigest.
 */
export interface DeviceRegistry<D = unknown> {
  list(): D[];
  get(id: DeviceId): D | undefined;
  issue(name: string, ctx: ConnContext, pairingId: PairingId): { deviceId: DeviceId; token: string };
  rename(id: DeviceId, name: string): void;
  /** Order fixed: Delete the card cache and Hashi in the key library, and write device.revoked And finally shut down all the connections to the device.*/
  revoke(id: DeviceId, reason: 'user' | 'idle_expired' | 'self'): void;
  touch(id: DeviceId, ctx: ConnContext): void;
}
