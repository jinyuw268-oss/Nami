// 访问日志（08 第 1.1 节）与 api.auth_rejected 的合并（5.4）。
// 每个请求回应之后写一行：时间、监听器、凭据种类和设备标识、方法、路由名（表外记 unmatched）、不含查询串的路径、状态码、错误码、耗时。
// 不记请求头、请求体、查询串和响应体（A-18，SR-79）。高频成功请求按路由每分钟一行带次数；第 2 至 7 步拒绝的按地址和错误码每分钟一行。
import type { Logger, Principal } from '@product/contracts';
import { AUTH_REJECTED_REASONS, type ApiAuthRejectedData, type EventDraft, type JsonValue, type ListenerKind } from '@product/protocol';
import type { GatewayRecorder } from '../auth/desktop.js';
import type { MinuteBatch } from './minute-batch.js';

export interface AccessEntry {
  readonly listener: ListenerKind;
  readonly principal?: Principal;
  readonly method: string;
  readonly route?: string;            // 没匹配上路由表时没有
  readonly path: string;              // 不含查询串
  readonly status: number;
  readonly code?: string;             // 错误响应的码
  readonly reason?: string;           // 401 的 details.reason
  readonly ms: number;
  readonly addr: string;
}

export const ACCESS_LOG = Object.freeze({
  mergedRoutes: Object.freeze(['computer.input', 'blob.get', 'avatar.file', 'static.get', 'plugin.panelFile']),
  /** 第 2 至 7 步（Host、Origin、凭据、权限、限流）拒绝时的码。 */
  gateCodes: Object.freeze(['bad_host', 'bad_origin', 'unauthenticated', 'credential_not_allowed_here', 'insufficient_scope', 'rate_limited', 'locked_out']),
  /** 5.4：api.auth_rejected 每分钟最多这么多条，超出的并入一条汇总。 */
  authRejectedPerMinute: 30,
});

type AuthRejectedReason = (typeof AUTH_REJECTED_REASONS)[number];

const UNAUTHENTICATED: Readonly<Record<string, AuthRejectedReason>> = Object.freeze({
  missing: 'missing_credential', invalid: 'invalid_credential', expired: 'expired', revoked: 'revoked', wrong_listener: 'wrong_listener', locked_out: 'rate_limited',
});

/** 哪些拒绝写 api.auth_rejected、写成哪个 reason（01 的取值表）；请求太频繁（凭据有效）不算认证被拒。 */
export function authRejectedReason(entry: Pick<AccessEntry, 'code' | 'reason' | 'principal'>): AuthRejectedReason | undefined {
  switch (entry.code) {
    case 'bad_host': return 'bad_host';
    case 'bad_origin': return 'bad_origin';
    case 'insufficient_scope': return 'insufficient_scope';
    case 'credential_not_allowed_here': return 'wrong_listener';
    case 'locked_out': return 'rate_limited';
    case 'rate_limited': return entry.principal === undefined ? 'rate_limited' : undefined;
    case 'unauthenticated': return UNAUTHENTICATED[entry.reason ?? ''] ?? 'invalid_credential';
    default: return undefined;
  }
}

export interface AccessLogDeps {
  readonly log: Logger;
  readonly record: GatewayRecorder;
  readonly merged: MinuteBatch<Readonly<Record<string, JsonValue>>>;
  readonly rejections: MinuteBatch<Omit<ApiAuthRejectedData, 'count'>>;
}

function fieldsOf(entry: AccessEntry): Record<string, JsonValue> {
  const fields: Record<string, JsonValue> = {
    listener: entry.listener === 'loopback' ? 'loopback' : 'lan', credential: entry.principal?.kind ?? 'none',
    method: entry.method, route: entry.route ?? 'unmatched', path: entry.path, status: entry.status, ms: entry.ms,
  };
  if (entry.principal?.kind === 'device') fields['deviceId'] = entry.principal.deviceId;
  if (entry.code !== undefined) fields['code'] = entry.code;
  return fields;
}

export class AccessLog {
  readonly #deps: AccessLogDeps;

  constructor(deps: AccessLogDeps) {
    this.#deps = deps;
  }

  record(entry: AccessEntry): void {
    const fields = fieldsOf(entry);
    const reason = authRejectedReason(entry);
    if (reason !== undefined) {
      const route = entry.route ?? 'unmatched';
      this.#deps.rejections.add(`${entry.addr}\n${reason}\n${entry.listener}`, { route, reason, addr: entry.addr, listener: entry.listener });
    }
    if (entry.status < 400 && entry.route !== undefined && ACCESS_LOG.mergedRoutes.includes(entry.route)) {
      this.#deps.merged.add(`ok\n${entry.route}`, { listener: fields['listener'] ?? 'loopback', route: entry.route, status: entry.status });
    } else if (entry.code !== undefined && ACCESS_LOG.gateCodes.includes(entry.code)) {
      this.#deps.merged.add(`gate\n${entry.addr}\n${entry.code}`, { listener: fields['listener'] ?? 'loopback', code: entry.code, status: entry.status });
    } else {
      this.#deps.log.info('access', fields);
    }
  }
}

/** 一分钟的 api.auth_rejected：前 30 个来源各一条，余下的并成一条不带地址的汇总（reason 与 route 取并入的第一条，暂定）。 */
export function emitAuthRejected(record: GatewayRecorder, entries: readonly { value: Omit<ApiAuthRejectedData, 'count'>; count: number }[]): void {
  const kept = entries.slice(0, ACCESS_LOG.authRejectedPerMinute);
  const rest = entries.slice(ACCESS_LOG.authRejectedPerMinute);
  const draft = (data: ApiAuthRejectedData): EventDraft => ({
    type: 'api.auth_rejected', provenance: 'observed', actor: { kind: 'system', module: 'gateway' }, scope: {}, data: { ...data },
  });
  for (const { value, count } of kept) record.record(draft({ ...value, count }));
  const first = rest[0];
  if (first === undefined) return;
  const { route, reason, listener } = first.value;
  record.record(draft({ route, reason, listener, count: rest.reduce((sum, entry) => sum + entry.count, 0) }));
}
