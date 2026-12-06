// Visit log (Section 1.1 of 08) and api.auth_rejected the United Nations (5.4).
// Write a line after each request has been responded to: time, listening devices, identification by type of document and equipment, method, route name (extra-spectra)unmatched) without a path to a query string, status code, error code, time-consuming.
// Do not mind header, requesting body, query string and responder (A-18, SR-79. HF successful requests per line of route per minute; 2-7 steps rejected per address and error code per line of minute.
import type { Logger, Principal } from '@product/contracts';
import { AUTH_REJECTED_REASONS, type ApiAuthRejectedData, type EventDraft, type JsonValue, type ListenerKind } from '@product/protocol';
import type { GatewayRecorder } from '../auth/desktop.js';
import type { MinuteBatch } from './minute-batch.js';

export interface AccessEntry {
  readonly listener: ListenerKind;
  readonly principal?: Principal;
  readonly method: string;
  readonly route?: string;            // I didn't match the router.
  readonly path: string;              // Query Thread Not Contained
  readonly status: number;
  readonly code?: string;             // Code for Wrong Response
  readonly reason?: string;           // 401 details.reason
  readonly ms: number;
  readonly addr: string;
}

export const ACCESS_LOG = Object.freeze({
  mergedRoutes: Object.freeze(['computer.input', 'blob.get', 'avatar.file', 'static.get', 'plugin.panelFile']),
  /** Steps 2 to 7 (in the case of the Host, Origin The number of the refusal.*/
  gateCodes: Object.freeze(['bad_host', 'bad_origin', 'unauthenticated', 'credential_not_allowed_here', 'insufficient_scope', 'rate_limited', 'locked_out']),
  /** 5.4: api.auth_rejected So many more per minute, the excess is combined in a summary.*/
  authRejectedPerMinute: 30,
});

type AuthRejectedReason = (typeof AUTH_REJECTED_REASONS)[number];

const UNAUTHENTICATED: Readonly<Record<string, AuthRejectedReason>> = Object.freeze({
  missing: 'missing_credential', invalid: 'invalid_credential', expired: 'expired', revoked: 'revoked', wrong_listener: 'wrong_listener', locked_out: 'rate_limited',
});

/** Which ones refuse to write?api.auth_rejected Which one?reason (01 value-taking form); too often (valid) requests do not count as denial of authentication.*/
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

/** One minute.api.auth_rejected: one article each of the first 30 sources, and the rest of it is combined into a summary without an address (see table).reason and route (Consolidated in Article 1, provisional)*/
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
