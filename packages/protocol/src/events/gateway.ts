// device、api、settings 三个领域的事件（01 第 3.9 节；完整数据归 08 第 14.1 节）：都归 08、产生者 gateway、observed、durable，没有任务范围。
// 配对相关的 corr 用 pairingId（01 第 3.9 节末段）。事件里没有配对码、令牌、登录码的位置，只有标识（08 第 3.3 节；10 SR-79）；
// 校验按“不认识的字段算错”写，所以有人把它们塞进来会被拒。
// 监听种类、会话持有者、推送传输、设置键取 G 线本机接口分区（src/api/）的类型，不另写一份。
import { SETTINGS, sessionHolder, streamTransport, type ListenerKind, type SessionHolder, type SettingKey, type StreamTransport } from '../api/index.js';
import { defineEvents } from '../catalog.js';
import type { EpochMs } from '../envelope.js';
import { id, type DeviceId, type PairingId, type SessionId } from '../ids.js';
import { array, integer, json, named, object, oneOf, optional, string, type JsonValue, type Schema } from '../schema.js';
import { epochMs } from './shared.js';

const nonEmpty = string({ minLength: 1 });
const port = integer({ min: 1, max: 65535 });

/** 监听器的种类（08 第 3.1 节 ListenerKind，api/ 只有类型没有校验；预留的 lan_tls、remote 现在不收，加上时升版本）。 */
const listenerKind: Schema<ListenerKind> = oneOf(['loopback', 'lan_plain']);

/** 推送连接的传输（08 第 8.5 节）。暂定：01 第 3.9 节只写“transport”，没说是监听器种类还是推送传输；取推送传输。 */
const pushTransport = streamTransport;

/** 设备的范围（08 第 3.4 节 DeviceScope）：现在只有 device。 */
const DEVICE_SCOPES = ['device'] as const;

// ---- device.* ----

/** 08 第 3.3 节：配对码只在内存里，事件不记。 */
export interface DevicePairingStartedData { pairingId: PairingId; scope: 'device'; expiresAt: EpochMs; maxAttempts: number }
export const devicePairingStartedData: Schema<DevicePairingStartedData> = named('DevicePairingStartedData', object({
  pairingId: id('pai'), scope: oneOf(DEVICE_SCOPES), expiresAt: epochMs, maxAttempts: integer({ min: 1 }),
}));

/** userAgent 暂定可选：08 第 3.4 节 PairingState.claim.userAgent 与 DeviceState.userAgent 都是可选；手机不一定报。 */
export interface DevicePairedData { pairingId: PairingId; deviceId: DeviceId; name: string; scope: 'device'; addr: string; userAgent?: string }
export const devicePairedData: Schema<DevicePairedData> = named('DevicePairedData', object({
  pairingId: id('pai'), deviceId: id('dev'), name: nonEmpty, scope: oneOf(DEVICE_SCOPES), addr: nonEmpty, userAgent: optional(string()),
}));

/** name、addr、userAgent 是手机自报的，界面当纯文本显示（08 第 3.3 节）。 */
export interface DevicePairingClaimedData { pairingId: PairingId; name: string; addr: string; userAgent?: string }
export const devicePairingClaimedData: Schema<DevicePairingClaimedData> = named('DevicePairingClaimedData', object({
  pairingId: id('pai'), name: nonEmpty, addr: nonEmpty, userAgent: optional(string()),
}));

/** 配对失败的原因（08 第 14.1 节补全）。 */
export const PAIRING_FAILED_REASONS = ['bad_code', 'expired', 'burned', 'denied', 'confirm_timeout', 'cancelled', 'phone_gone'] as const;
/** pairingId 可选：没有进行中的配对时输码也算一次失败（08 第 3.3 节“不泄露原因”），这时没有标识，事件的 corr 也就没有（暂定）。 */
export interface DevicePairingFailedData {
  pairingId?: PairingId; addr?: string; attempts?: number; reason: (typeof PAIRING_FAILED_REASONS)[number];
}
export const devicePairingFailedData: Schema<DevicePairingFailedData> = named('DevicePairingFailedData', object({
  pairingId: optional(id('pai')), addr: optional(nonEmpty), attempts: optional(integer({ min: 0 })), reason: oneOf(PAIRING_FAILED_REASONS),
}));

/** 锁定的触发方（08 第 14.1 节补全）。 */
export const LOCKED_OUT_TRIGGERS = ['pairing', 'login_code'] as const;
/** 暂定：01 第 3.9 节的表给 device.locked_out 列了 reason，08 第 14.1 节的补全只列 addr、until、trigger；取 08 的，不写 reason。 */
export interface DeviceLockedOutData { addr: string; until: EpochMs; trigger: (typeof LOCKED_OUT_TRIGGERS)[number] }
export const deviceLockedOutData: Schema<DeviceLockedOutData> = named('DeviceLockedOutData', object({
  addr: nonEmpty, until: epochMs, trigger: oneOf(LOCKED_OUT_TRIGGERS),
}));

export interface DeviceRenamedData { deviceId: DeviceId; name: string }
export const deviceRenamedData: Schema<DeviceRenamedData> = named('DeviceRenamedData', object({ deviceId: id('dev'), name: nonEmpty }));

/** 吊销的原因（08 第 3.4 节 DeviceState.revokedReason）。 */
export const DEVICE_REVOKED_REASONS = ['user', 'idle_expired', 'self'] as const;
export interface DeviceRevokedData { deviceId: DeviceId; reason: (typeof DEVICE_REVOKED_REASONS)[number] }
export const deviceRevokedData: Schema<DeviceRevokedData> = named('DeviceRevokedData', object({
  deviceId: id('dev'), reason: oneOf(DEVICE_REVOKED_REASONS),
}));

/** addr 是这次连接的地址：与该设备的 lastAddr 不同时推算出 addrChange（08 第 3.4 节）。 */
export interface DeviceConnectedData { deviceId: DeviceId; transport: StreamTransport; addr: string }
export const deviceConnectedData: Schema<DeviceConnectedData> = named('DeviceConnectedData', object({
  deviceId: id('dev'), transport: pushTransport, addr: nonEmpty,
}));
export interface DeviceDisconnectedData { deviceId: DeviceId; transport: StreamTransport; addr: string }
export const deviceDisconnectedData: Schema<DeviceDisconnectedData> = named('DeviceDisconnectedData', object({
  deviceId: id('dev'), transport: pushTransport, addr: nonEmpty,
}));

// ---- api.* ----

/** 被拒的原因（08 第 14.1 节补全）。 */
export const AUTH_REJECTED_REASONS = [
  'missing_credential', 'invalid_credential', 'expired', 'revoked', 'insufficient_scope', 'bad_host', 'bad_origin', 'wrong_listener',
  'not_private_address', 'rate_limited',
] as const;
/**
 * 同一来源每分钟合并一条，count 是合并的次数；全局上限（每分钟 30 条）以外的并入一条汇总，汇总条没有 addr（08 第 5.4 节）。
 * 数据里不记请求头、请求体、查询串（08 第 1.1 节访问日志；10 SR-79）。
 * 暂定：route 照 01 第 3.9 节必填，值是路由名，路由表以外的写 unmatched（08 第 1.1 节访问日志的写法）；汇总条的 route 文档没写，不限定非空。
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

/** 监听关闭的原因（08 第 14.1 节；auto_off 来自 08 第 4.1 节 H3）。 */
export const LISTENER_STOPPED_REASONS = ['user', 'service_stopping', 'error', 'auto_off'] as const;
export interface ApiListenerStoppedData { listener: ListenerKind; reason: (typeof LISTENER_STOPPED_REASONS)[number] }
export const apiListenerStoppedData: Schema<ApiListenerStoppedData> = named('ApiListenerStoppedData', object({
  listener: listenerKind, reason: oneOf(LISTENER_STOPPED_REASONS),
}));

/** sessionId 是标识（前缀 ssn），不是令牌（令牌以 ses_ 开头，不进记录，08 第 3.1 节）。 */
export interface ApiSessionCreatedData { sessionId: SessionId; holder: SessionHolder; addr: string }
export const apiSessionCreatedData: Schema<ApiSessionCreatedData> = named('ApiSessionCreatedData', object({
  sessionId: id('ssn'), holder: sessionHolder, addr: nonEmpty,
}));

/** 会话结束的原因（08 第 14.1 节）。 */
export const SESSION_ENDED_REASONS = ['logout', 'evicted', 'service_stopping'] as const;
export interface ApiSessionEndedData { sessionId: SessionId; reason: (typeof SESSION_ENDED_REASONS)[number] }
export const apiSessionEndedData: Schema<ApiSessionEndedData> = named('ApiSessionEndedData', object({
  sessionId: id('ssn'), reason: oneOf(SESSION_ENDED_REASONS),
}));

// ---- settings.* ----

/** 设置键（08 第 6.7 节的表；产生者 gateway）就是 api/ 的 SETTINGS 表里的键，事件不另列一份。不认识的键写入前就回 422，所以这里不收。 */
export const SETTINGS_CHANGED_KEYS: readonly SettingKey[] = Object.freeze(Object.keys(SETTINGS).filter((key): key is SettingKey => Object.hasOwn(SETTINGS, key)));
/** value 是任意 JSON 值：各键的取值范围由 settings.set 写入前校验（08 第 6.7 节），事件只记结果。 */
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

// 都归 08、产生者 gateway、observed（默认）、没有任务范围、不引用大块内容、durable（默认）。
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
