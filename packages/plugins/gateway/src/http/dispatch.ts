// Order of processing of a request (08 Section 1.1 2-10 steps): Host♪ ♪ Roads match, ♪Origin By the evidence, authority, restricted flow, verification, cylindrical, etc., execution.
// Step 1 (link filter) is done on the listening device; the three routers that push the stream are passed by step 7 to the one that push the stream.HTTP Framework.ApiRequest.
import { createHash } from 'node:crypto';
import type { AuthFailure, BlobStore, Clock, ConnContext, Principal } from '@product/contracts';
import {
  id, matchRoute, type CommandId, type JsonValue, type ListenerKind, type RouteSpec,
} from '@product/protocol';
import type { DesktopAuth } from '../auth/desktop.js';
import type { RateLimiter } from '../guard/rate.js';
import { hostAllowed, originAllowed } from '../guard/hosts.js';
import type { GatewayHost, HostOutcome, UserActor } from '../host.js';
import { ATTACHMENT_LIMITS, attachmentQuota, storeAttachment } from './attachment-upload.js';
import { decodeParams } from './decode.js';
import { deviceValueLimit, deviceWorkspaceLimit } from './device-limits.js';
import { handlingOf } from './handling.js';
import { fingerprintOf, type IdempotencyTable } from './idempotency.js';
import { handleLocal } from './local.js';
import type { Pages } from './pages.js';
import { rejectionResponse } from './rejection.js';
import type { SettingsWriter } from './settings.js';
import { API_HEADERS, failure, fromError, jsonResponse, type ApiResponse } from './respond.js';
import type { UserTextGuard } from './user-text.js';

/** headers The key is lowercase.body It's a read-out request.*/
export interface ApiRequest {
  readonly method: string;
  readonly url: string;                                  // Path plus query string
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly body?: Uint8Array;
  readonly conn: ConnContext;
}

export type Outcome =
  | { readonly kind: 'response'; readonly response: ApiResponse }
  | { readonly kind: 'stream'; readonly route: RouteSpec; readonly principal: Principal; readonly query: URLSearchParams; readonly lastEventId?: string };

/** Visiting logs for: matching the route name, the person identified.*/
export interface RequestSeen { route?: string; principal?: Principal }

export interface DispatchDeps {
  readonly clock: Clock;
  readonly auth: DesktopAuth;
  readonly host: GatewayHost;
  readonly limiter: RateLimiter;
  readonly idempotency: IdempotencyTable;
  /** This is the wire.Host White List (Section 5.2 of 08).*/
  hosts(listener: ListenerKind): readonly string[];
  /** 500 errorId It's a log.*/
  errorId(): string;
  /** Page Directory (--ui-dir; when not given static.get Return 501.*/
  readonly pages?: Pages;
  /** Step 8 to check if you have saved the key in your text; do not check it when you don't;*/
  readonly userText?: UserTextGuard;
  /** settings.set Write settings.changed;back when not given 501 not_implemented (Irresponsible execution record)*/
  readonly settings?: SettingsWriter;
  /** attachment.upload Large block (08 Section 6.8); return 501.*/
  readonly blobs?: Pick<BlobStore, 'put'>;
}

const COMMAND_ID = id('cmd');
const UNAUTHENTICATED_MESSAGE = '没有有效的凭据';

const reply = (response: ApiResponse): Outcome => ({ kind: 'response', response });

export function bearerOf(header: string | undefined): string | undefined {
  if (header === undefined) return undefined;
  return header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : header;
}

function rejected(fail: AuthFailure['fail']): ApiResponse {
  if (fail === 'wrong_listener') return failure('credential_not_allowed_here', '这种凭据不能在这个地址上用');
  if (fail === 'locked_out') return failure('locked_out', '这个地址暂时被锁定', { retryAfterMs: 60_000 });
  return failure('unauthenticated', UNAUTHENTICATED_MESSAGE, { details: { reason: fail } });
}

function ownerKey(principal: Principal | undefined, conn: ConnContext): string {
  if (principal === undefined) return `addr:${conn.remoteAddr}`;
  return principal.kind === 'desktop' ? principal.sessionId : principal.deviceId;
}

export class Dispatcher {
  readonly #deps: DispatchDeps;

  constructor(deps: DispatchDeps) {
    this.#deps = deps;
  }

  async handle(req: ApiRequest, seen: RequestSeen = {}): Promise<Outcome> {
    const { conn } = req;
    const now = this.#deps.clock.now();
    if (!hostAllowed(conn.host, this.#deps.hosts(conn.listener))) return reply(failure('bad_host', '请求的主机名不对'));
    if (req.method === 'OPTIONS') return reply(failure('method_not_allowed', '不支持跨域预检'));
    const url = new URL(req.url, 'http://gateway.invalid');
    const match = matchRoute(req.method, url.pathname);
    const spec = match.kind === 'found' ? match.route : undefined;
    if (spec !== undefined) seen.route = spec.name;
    if (spec?.name !== 'plugin.panelFile' && !originAllowed(conn.origin, this.#deps.hosts(conn.listener))) return reply(failure('bad_origin', '请求的来源不对'));
    let principal: Principal | undefined;
    if (spec?.permission !== 'public') {
      const blocked = this.#deps.limiter.authBlocked(conn.remoteAddr, now);
      if (!blocked.ok) return reply(failure('rate_limited', '认证失败太多，请稍后再试', { retryAfterMs: blocked.retryAfterMs }));
      const result = this.#deps.auth.authenticate(bearerOf(req.headers['authorization']), conn);
      if ('fail' in result) {
        if (result.fail !== 'missing') this.#deps.limiter.authFailed(conn.remoteAddr, now);
        return reply(rejected(result.fail));
      }
      principal = result;
      seen.principal = result;
    }
    if (match.kind === 'not_found') return reply(failure('not_found', '没有这条路由'));
    if (match.kind === 'method_not_allowed') return reply(fromAllow(match.allow));
    const route = match.route;
    if (route.listeners !== undefined && !route.listeners.includes(conn.listener)) return reply(failure('credential_not_allowed_here', '这条路由不能在这个地址上用'));
    if (route.permission === 'desktop' && principal?.kind !== 'desktop') return reply(failure('insufficient_scope', '这件事只能在电脑上做', { details: { reason: 'route' } }));
    const subject = principal === undefined ? { addr: conn.remoteAddr } : { addr: conn.remoteAddr, principal: ownerKey(principal, conn), desktop: principal.kind === 'desktop' };
    const rate = this.#deps.limiter.request(subject, route.kind === 'command', now);
    if (!rate.ok) return reply(failure('rate_limited', '请求太频繁', { retryAfterMs: rate.retryAfterMs }));
    if (route.name === 'attachment.upload') return reply(await this.#upload(req, principal, conn, url.pathname));
    const handling = handlingOf(route);
    if (handling === 'absent') return reply(failure('not_found', '没有这条路由'));
    if (handling === 'stream' && principal !== undefined) {
      const lastEventId = req.headers['last-event-id'];
      return lastEventId === undefined ? { kind: 'stream', route, principal, query: url.searchParams } : { kind: 'stream', route, principal, query: url.searchParams, lastEventId };
    }
    if (handling === 'page' && this.#deps.pages !== undefined) return reply(await this.#deps.pages.serve(url.pathname));
    if (handling === 'unsupported') return reply(failure('unsupported', '这一版还不做这件事'));
    if (handling === 'page') return reply(failure('not_implemented', '这条路由在本机服务里还没接上'));
    const decoded = decodeParams(route, match.params, url.searchParams, req.headers['content-type'], req.body);
    if (!decoded.ok) return reply(fromError(decoded.error));
    const quota = attachmentQuota(route.name, decoded.params);
    if (quota !== undefined) return reply(quota);
    if (principal?.kind === 'device') {
      const limited = deviceValueLimit(route.name, decoded.params)
        ?? await deviceWorkspaceLimit(this.#deps.host, { kind: 'user', deviceId: principal.deviceId }, route.name, decoded.params, () => this.#deps.errorId());
      if (limited !== undefined) return reply(limited);
    }
    const leaked = route.kind === 'command' ? this.#deps.userText?.check(route.name, decoded.params) : undefined;
    if (leaked !== undefined) return reply(leaked);
    if (route.kind !== 'command' || route.permission === 'public') return reply(await this.#execute(route, decoded.params, principal, conn, undefined));
    const key = COMMAND_ID.check(req.headers['idempotency-key']);
    if (!key.ok) return reply(failure('idempotency_key_required', '写请求要带 Idempotency-Key: cmd_…'));
    const begun = this.#deps.idempotency.begin(ownerKey(principal, conn), key.value, fingerprintOf(route.method, url.pathname, decoded.params));
    if (begun.kind === 'replay') return reply(begun.response);
    if (begun.kind === 'reused') return reply(failure('idempotency_key_reused', '同一个幂等键用在了不同的请求上'));
    if (begun.kind === 'running') {
      const settled = await begun.wait();
      return reply(settled ?? failure('command_in_progress', '同一个请求还在处理', { retryAfterMs: 1000 }));
    }
    let response: ApiResponse = failure('internal', '本机服务出错了', { errorId: this.#deps.errorId() });
    try {
      response = await this.#execute(route, decoded.params, principal, conn, key.value);
      return reply(response);
    } finally {
      begun.finish(response);
    }
  }

  async #upload(req: ApiRequest, principal: Principal | undefined, conn: ConnContext, path: string): Promise<ApiResponse> {
    const type = req.headers['content-type']?.split(';')[0]?.trim().toLowerCase();
    if (type !== 'application/octet-stream') return failure('unsupported_media_type', '上传附件要是 application/octet-stream');
    const bytes = req.body ?? new Uint8Array();
    if (bytes.length > ATTACHMENT_LIMITS.maxFileBytes) return failure('payload_too_large', '单个附件不能超过 30 MB');
    const blobs = this.#deps.blobs;
    if (blobs === undefined) return failure('not_implemented', '附件上传还没接上大块内容库');
    if (principal === undefined) return failure('unauthenticated', UNAUTHENTICATED_MESSAGE);
    const key = COMMAND_ID.check(req.headers['idempotency-key']);
    if (!key.ok) return failure('idempotency_key_required', '写请求要带 Idempotency-Key: cmd_…');
    const digest = createHash('sha256').update(bytes).digest('hex');
    const begun = this.#deps.idempotency.begin(ownerKey(principal, conn), key.value, fingerprintOf('POST', path, { name: req.headers['x-file-name'] ?? '', sha256: digest, size: bytes.length }));
    if (begun.kind === 'replay') return begun.response;
    if (begun.kind === 'reused') return failure('idempotency_key_reused', '同一个幂等键用在了不同的请求上');
    if (begun.kind === 'running') {
      const settled = await begun.wait();
      return settled ?? failure('command_in_progress', '同一个请求还在处理', { retryAfterMs: 1000 });
    }
    let response = failure('internal', '本机服务出错了', { errorId: this.#deps.errorId() });
    try {
      const stored = await storeAttachment(blobs, bytes, req.headers['x-file-name']);
      const blob: Record<string, JsonValue> = { hash: stored.blob.hash, size: stored.blob.size, mime: stored.blob.mime };
      if (stored.blob.name !== undefined) blob['name'] = stored.blob.name;
      if (stored.blob.containsSecret === true) blob['containsSecret'] = true;
      response = jsonResponse(201, { attachment: { blob, name: stored.name } });
      return response;
    } finally {
      begun.finish(response);
    }
  }

  async #execute(route: RouteSpec, params: Record<string, JsonValue>, principal: Principal | undefined, conn: ConnContext, commandId: CommandId | undefined): Promise<ApiResponse> {
    if (handlingOf(route) === 'settings') {
      if (commandId === undefined) throw new Error('settings.set 到这里时幂等键已经查过');
      return this.#deps.settings === undefined ? failure('not_implemented', '设置还没接上执行记录') : this.#deps.settings.set(params, commandId);
    }
    if (handlingOf(route) === 'local') return handleLocal(this.#deps.auth, { route, params, principal, conn, commandId, now: this.#deps.clock.now() });
    const actor: UserActor = {
      kind: 'user', ...(principal?.kind === 'device' ? { deviceId: principal.deviceId } : {}), ...(commandId === undefined ? {} : { commandId }),
    };
    const errorId = (): string => this.#deps.errorId();
    if (route.kind === 'query' && route.name === 'blob.get') return readBlobBytes(this.#deps.blobs, params);
    if (route.kind === 'query') return outcomeOf(await this.#deps.host.query(route.name, params, actor), errorId, (value) => jsonResponse(200, value));
    const result = await this.#deps.host.command(route.name, params, actor);
    return outcomeOf(result, errorId, (value) => {
      if (commandId === undefined) throw new Error('宿主的命令都要带幂等键');
      const body: Record<string, JsonValue> = { commandId, status: value.status };
      if (value.seq !== undefined) body['seq'] = value.seq;
      if (value.events !== undefined) body['events'] = [...value.events];
      if (value.data !== undefined) body['data'] = value.data;
      return jsonResponse(value.status === 'applied' ? 200 : 202, body);
    });
  }
}

function blobReader(blobs: Pick<BlobStore, 'put'> | undefined): ((hash: string) => Promise<Uint8Array | undefined>) | undefined {
  if (blobs === undefined || !('readBlob' in blobs)) return undefined;
  const read = blobs.readBlob;
  return typeof read === 'function' ? read.bind(blobs) : undefined;
}

async function readBlobBytes(blobs: Pick<BlobStore, 'put'> | undefined, params: Record<string, JsonValue>): Promise<ApiResponse> {
  const hash = params['hash'];
  const read = blobReader(blobs);
  if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) return failure('not_found', '没有这份大块内容');
  if (read === undefined) return failure('not_implemented', '取大块内容还没接上');
  const bytes = await read(hash);
  if (bytes === undefined) return failure('not_found', '没有这份大块内容');
  return {
    status: 200,
    headers: {
      ...API_HEADERS,
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'private, max-age=86400',
    },
    bytes,
  };
}

function fromAllow(allow: readonly string[]): ApiResponse {
  const base = failure('method_not_allowed', '这条路由不支持这个方法');
  return { ...base, headers: { ...base.headers, Allow: allow.join(', ') } };
}

function outcomeOf<T>(result: HostOutcome<T>, errorId: () => string, ok: (value: T) => ApiResponse): ApiResponse {
  return result.ok ? ok(result.value) : rejectionResponse(result.rejection, errorId);
}
