// client 统一抛 ApiError（08 第 10 节，字段同 2.3）。network_error、bad_response 只在 client 里出现：
// 2.3 没有“连不上”和“回应的格式不对”，暂定这两个码。
import { apiErrorBody, parseJson, UNAUTHENTICATED_REASONS, type UnauthenticatedReason } from '@product/protocol';

export type ClientErrorCode = 'network_error' | 'bad_response';

export interface ApiErrorInit {
  code: string; status: number; message: string; retryable: boolean; details?: Record<string, unknown>;
  errorId?: string; retryAfterSeconds?: number;
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;      // network_error 是 0
  readonly retryable: boolean;
  readonly details: Record<string, unknown> | undefined;
  /** 500 带的错误号，与本机服务的日志对应（08 第 2.3 节）。 */
  readonly errorId: string | undefined;
  /** 回应的 Retry-After（秒）；没带或不是秒数时没有。 */
  readonly retryAfterSeconds: number | undefined;

  constructor(init: ApiErrorInit) {
    super(init.message);
    this.name = 'ApiError';
    this.code = init.code;
    this.status = init.status;
    this.retryable = init.retryable;
    this.details = init.details;
    this.errorId = init.errorId;
    this.retryAfterSeconds = init.retryAfterSeconds;
  }
}

export function badResponse(status: number, message: string): ApiError {
  return new ApiError({ code: 'bad_response', status, message, retryable: false });
}

export function networkError(reason: 'timeout' | 'fetch_failed'): ApiError {
  const message = reason === 'timeout' ? '本机服务没有按时回应' : '连不上本机服务';
  return new ApiError({ code: 'network_error', status: 0, message, retryable: true, details: { reason } });
}

/** 401 的 details.reason（08 第 2.3 节）；没有或不认识的按 invalid。 */
export function unauthenticatedReason(error: ApiError): UnauthenticatedReason {
  const reason = error.details?.['reason'];
  return UNAUTHENTICATED_REASONS.find((known) => known === reason) ?? 'invalid';
}

/** 非 2xx 的回应：体是 2.3 的格式就照搬，不是（例如中间层的页面）就是 bad_response。 */
export function errorFromResponse(status: number, text: string, headers?: Headers): ApiError {
  const parsed = parseJson(text, apiErrorBody);
  if (!parsed.ok) return badResponse(status, `状态码 ${status} 的回应不是 08 第 2.3 节的错误格式`);
  const { code, message, retryable, details, errorId } = parsed.value.error;
  const retryAfter = headers?.get('retry-after');
  return new ApiError({
    code, status, message, retryable,
    ...(details === undefined ? {} : { details }),
    ...(errorId === undefined ? {} : { errorId }),
    ...(retryAfter !== undefined && retryAfter !== null && /^[0-9]+$/.test(retryAfter) ? { retryAfterSeconds: Number(retryAfter) } : {}),
  });
}
