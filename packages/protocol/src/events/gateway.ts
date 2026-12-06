// device, api, settings Events in three fields (01 Section 3.9; complete data in 08 Section 14.1) all in 08, generator gateway, observed, durable There's no mission.
// Match Related corr Use pairingId (01 Section 3.9, end of paragraph). No pairing, tokens, login, only markings. (08 Section 3.3; SR-79);
// Checking "unknown fields miscalculated" so someone would have to put them in.
// Listening type, session holder, push transfer, set key to G Sub-part of the radio interface (in thousands of US dollars)src/api/The type, no other.
import { SETTINGS, sessionHolder, streamTransport, type ListenerKind, type SessionHolder, type SettingKey, type StreamTransport } from '../api/index.js';
import { defineEvents } from '../catalog.js';
import type { EpochMs } from '../envelope.js';
import { id, type DeviceId, type PairingId, type SessionId } from '../ids.js';
import { array, integer, json, named, object, oneOf, optional, string, type JsonValue, type Schema } from '../schema.js';
import { epochMs } from './shared.js';

const nonEmpty = string({ minLength: 1 });
const port = integer({ min: 1, max: 65535 });

/** Type of listening device (08 Section 3.1)ListenerKind, api/Type only not verified; reserved lan_tls, remote No, no, no.*/
const listenerKind: Schema<ListenerKind> = oneOf(['loopback', 'lan_plain']);

/** Transfer of connection (08 § 8.5). Q.:01 Section 3.9 only written."transport" No indication of the type of listening device or the transmission; extraction of the transmission.*/
const pushTransport = streamTransport;

/** Scope of equipment (Section 3.4)DeviceScope: Now only device. */
const DEVICE_SCOPES = ['device'] as const;

// ---- device.* ----

/** Section 3.3: Pyramids are only in memory and events are not recorded.*/
export interface DevicePairingStartedData { pairingId: PairingId; scope: 'device'; expiresAt: EpochMs; maxAttempts: number }
export const devicePairingStartedData: Schema<DevicePairingStartedData> = named('DevicePairingStartedData', object({
  pairingId: id('pai'), scope: oneOf(DEVICE_SCOPES), expiresAt: epochMs, maxAttempts: integer({ min: 1 }),
}));

/** userAgent Provisional options: 08 Section 3.4 PairingState.claim.userAgent and DeviceState.userAgent It's all optional; the phone doesn't always report.*/
export interface DevicePairedData { pairingId: PairingId; deviceId: DeviceId; name: string; scope: 'device'; addr: string; userAgent?: string }
export const devicePairedData: Schema<DevicePairedData> = named('DevicePairedData', object({
  pairingId: id('pai'), deviceId: id('dev'), name: nonEmpty, scope: oneOf(DEVICE_SCOPES), addr: nonEmpty, userAgent: optional(string()),
}));

/** name, addr, userAgent It's a cell phone self-report, and the interface is displayed in plain text (08, section 3.3).*/
export interface DevicePairingClaimedData { pairingId: PairingId; name: string; addr: string; userAgent?: string }
export const devicePairingClaimedData: Schema<DevicePairingClaimedData> = named('DevicePairingClaimedData', object({
  pairingId: id('pai'), name: nonEmpty, addr: nonEmpty, userAgent: optional(string()),
}));

/** Reason for failure in matching (08 § 14.1 completion)*/
export const PAIRING_FAILED_REASONS = ['bad_code', 'expired', 'burned', 'denied', 'confirm_timeout', 'cancelled', 'phone_gone'] as const;
/** pairingId Optional: Failure to match an ongoing match count as a failure (08 Section 3.3 "No Reason for Disclosure"), without identification, event corr And there's no.*/
export interface DevicePairingFailedData {
  pairingId?: PairingId; addr?: string; attempts?: number; reason: (typeof PAIRING_FAILED_REASONS)[number];
}
export const devicePairingFailedData: Schema<DevicePairingFailedData> = named('DevicePairingFailedData', object({
  pairingId: optional(id('pai')), addr: optional(nonEmpty), attempts: optional(integer({ min: 0 })), reason: oneOf(PAIRING_FAILED_REASONS),
}));

/** Locked trigger (08 § 14.1 COMPLETE).*/
export const LOCKED_OUT_TRIGGERS = ['pairing', 'login_code'] as const;
/** Provisional 01 Table of Section 3.9 device.locked_out Yes.reason 08 Complete column of section 14.1 addr, until, trigger;for those taking 08, not writing reason. */
export interface DeviceLockedOutData { addr: string; until: EpochMs; trigger: (typeof LOCKED_OUT_TRIGGERS)[number] }
export const deviceLockedOutData: Schema<DeviceLockedOutData> = named('DeviceLockedOutData', object({
  addr: nonEmpty, until: epochMs, trigger: oneOf(LOCKED_OUT_TRIGGERS),
}));

export interface DeviceRenamedData { deviceId: DeviceId; name: string }
export const deviceRenamedData: Schema<DeviceRenamedData> = named('DeviceRenamedData', object({ deviceId: id('dev'), name: nonEmpty }));

/** Reasons for revocation (Section 3.4)DeviceState.revokedReason). */
export const DEVICE_REVOKED_REASONS = ['user', 'idle_expired', 'self'] as const;
export interface DeviceRevokedData { deviceId: DeviceId; reason: (typeof DEVICE_REVOKED_REASONS)[number] }
export const deviceRevokedData: Schema<DeviceRevokedData> = named('DeviceRevokedData', object({
  deviceId: id('dev'), reason: oneOf(DEVICE_REVOKED_REASONS),
}));

/** addr The address of the connection: with the device.lastAddr Not all of them.addrChange (08 Section 3.4)*/
export interface DeviceConnectedData { deviceId: DeviceId; transport: StreamTransport; addr: string }
export const deviceConnectedData: Schema<DeviceConnectedData> = named('DeviceConnectedData', object({
  deviceId: id('dev'), transport: pushTransport, addr: nonEmpty,
}));
export interface DeviceDisconnectedData { deviceId: DeviceId; transport: StreamTransport; addr: string }
export const deviceDisconnectedData: Schema<DeviceDisconnectedData> = named('DeviceDisconnectedData', object({
  deviceId: id('dev'), transport: pushTransport, addr: nonEmpty,
}));

// ---- api.* ----

/** Reason for rejection (Section 14.1 COMPREHENSION). 5*/
export const AUTH_REJECTED_REASONS = [
  'missing_credential', 'invalid_credential', 'expired', 'revoked', 'insufficient_scope', 'bad_host', 'bad_origin', 'wrong_listener',
  'not_private_address', 'rate_limited',
] as const;
/**
 * The same source combines one item per minute.count is the number of times the merger is consolidated; a summary is added to the global ceiling (30 per minute), and no summary bar addr (08 Section 5.4 )
 * Data not bearing the header, requesting body, query string (08 Section 1.1 Access log; 10)SR-79).
 * Provisional: route 01 The value of Section 3.9 is the route name, written outside the route chart.unmatched (08 Section 1.1 Access logs); summary route The document is not written, it's not empty.
 */
export interface ApiAuthRejectedData {
  route: string; reason: (typeof AUTH_REJECTED_REASONS)[number]; addr?: string; count: number; listener: ListenerKind;
}
export const apiAuthRejectedData: Schema<ApiAuthRejectedData> = named('ApiAuthRejectedData', object({
  route: string(), reason: oneOf(AUTH_REJECTED_REASONS), addr: optional(nonEmpty), count: integer({ min: 1 }), listener: listenerKind,
}));

export interface ApiListenerStartedData { listener: ListenerKind; addresses: string[]; port: number }
export const apiListenerStartedData: Schema<ApiListenerStartedData> = named('ApiListenerStartedData', object({
  listener: listenerKind, addresses: array(nonEmpty), port,
}));

/** Reason for the wiretapping closure (Section 14.1; auto_off From 08 Section 4.1 H3). */
export const LISTENER_STOPPED_REASONS = ['user', 'service_stopping', 'error', 'auto_off'] as const;
export interface ApiListenerStoppedData { listener: ListenerKind; reason: (typeof LISTENER_STOPPED_REASONS)[number] }
export const apiListenerStoppedData: Schema<ApiListenerStoppedData> = named('ApiListenerStoppedData', object({
  listener: listenerKind, reason: oneOf(LISTENER_STOPPED_REASONS),
}));

/** sessionId It's a mark.ssn Not a token.ses_Start, no record, 08 Section 3.1.*/
export interface ApiSessionCreatedData { sessionId: SessionId; holder: SessionHolder; addr: string }
export const apiSessionCreatedData: Schema<ApiSessionCreatedData> = named('ApiSessionCreatedData', object({
  sessionId: id('ssn'), holder: sessionHolder, addr: nonEmpty,
}));

/** Reason for closing session (Section 14.1). 5*/
export const SESSION_ENDED_REASONS = ['logout', 'evicted', 'service_stopping'] as const;
export interface ApiSessionEndedData { sessionId: SessionId; reason: (typeof SESSION_ENDED_REASONS)[number] }
export const apiSessionEndedData: Schema<ApiSessionEndedData> = named('ApiSessionEndedData', object({
  sessionId: id('ssn'), reason: oneOf(SESSION_ENDED_REASONS),
}));

// ---- settings.* ----

/** Set key (08 Table for Section 6.7; generator gateway It's just...api/It's...SETTINGS The key in the table, not a separate one. The key that you don't know goes back to 422, so it's not here.*/
export const SETTINGS_CHANGED_KEYS: readonly SettingKey[] = Object.freeze(Object.keys(SETTINGS).filter((key): key is SettingKey => Object.hasOwn(SETTINGS, key)));
/** value Any way you want to be.JSON Value: The range of values to be taken by the key settings.set Write to pre-check (Section 6.7 of 08), event only results.*/
export interface SettingsChangedData { key: SettingKey; value: JsonValue }
export const settingsChangedData: Schema<SettingsChangedData> = named('SettingsChangedData', object({
  key: oneOf(SETTINGS_CHANGED_KEYS), value: json(),
}));

export interface GatewayEventData {
  'device.pairing_started': DevicePairingStartedData;
  'device.paired': DevicePairedData;
  'device.pairing_claimed': DevicePairingClaimedData;
  'device.pairing_failed': DevicePairingFailedData;
  'device.locked_out': DeviceLockedOutData;
  'device.renamed': DeviceRenamedData;
  'device.revoked': DeviceRevokedData;
  'device.connected': DeviceConnectedData;
  'device.disconnected': DeviceDisconnectedData;
  'api.auth_rejected': ApiAuthRejectedData;
  'api.listener_started': ApiListenerStartedData;
  'api.listener_stopped': ApiListenerStoppedData;
  'api.session_created': ApiSessionCreatedData;
  'api.session_ended': ApiSessionEndedData;
  'settings.changed': SettingsChangedData;
}

// All in 08, generator.gateway, observed (Default) No scope, no large sections, durable (default)
export const GATEWAY_EVENTS = defineEvents<GatewayEventData>({
  'device.pairing_started': { owner: '08', producers: ['gateway'], scope: [], corr: 'required', payload: devicePairingStartedData, blobs: 'none' },
  'device.paired': { owner: '08', producers: ['gateway'], scope: [], corr: 'required', payload: devicePairedData, blobs: 'none' },
  'device.pairing_claimed': { owner: '08', producers: ['gateway'], scope: [], corr: 'required', payload: devicePairingClaimedData, blobs: 'none' },
  'device.pairing_failed': { owner: '08', producers: ['gateway'], scope: [], corr: 'optional', payload: devicePairingFailedData, blobs: 'none' },
  'device.locked_out': { owner: '08', producers: ['gateway'], scope: [], corr: 'none', payload: deviceLockedOutData, blobs: 'none' },
  'device.renamed': { owner: '08', producers: ['gateway'], scope: [], corr: 'none', payload: deviceRenamedData, blobs: 'none' },
  'device.revoked': { owner: '08', producers: ['gateway'], scope: [], corr: 'none', payload: deviceRevokedData, blobs: 'none' },
  'device.connected': { owner: '08', producers: ['gateway'], scope: [], corr: 'none', payload: deviceConnectedData, blobs: 'none' },
  'device.disconnected': { owner: '08', producers: ['gateway'], scope: [], corr: 'none', payload: deviceDisconnectedData, blobs: 'none' },
  'api.auth_rejected': { owner: '08', producers: ['gateway'], scope: [], corr: 'none', payload: apiAuthRejectedData, blobs: 'none' },
  'api.listener_started': { owner: '08', producers: ['gateway'], scope: [], corr: 'none', payload: apiListenerStartedData, blobs: 'none' },
  'api.listener_stopped': { owner: '08', producers: ['gateway'], scope: [], corr: 'none', payload: apiListenerStoppedData, blobs: 'none' },
  'api.session_created': { owner: '08', producers: ['gateway'], scope: [], corr: 'none', payload: apiSessionCreatedData, blobs: 'none' },
  'api.session_ended': { owner: '08', producers: ['gateway'], scope: [], corr: 'none', payload: apiSessionEndedData, blobs: 'none' },
  'settings.changed': { owner: '08', producers: ['gateway'], scope: [], corr: 'none', payload: settingsChangedData, blobs: 'none' },
});
