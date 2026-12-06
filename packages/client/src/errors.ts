// client Unanimously throw.ApiError (08 Section 10 bytes, field same as 2.3).network_error, bad_response Only client Incoming:
// 2.3 There's no "not connected" and "not in the right format."
import { apiErrorBody, parseJson, UNAUTHENTICATED_REASONS, type UnauthenticatedReason } from '@product/protocol';

export type ClientErrorCode = 'network_error' | 'bad_response';

export interface ApiErrorInit {
  code: string; status: number; message: string; retryable: boolean; details?: Record<string, unknown>;
  errorId?: string; retryAfterSeconds?: number;
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;      // network_error Yes, zero.
  readonly retryable: boolean;
  readonly details: Record<string, unknown> | undefined;
  /** 500 with error numbers corresponding to logbooks of the service (08 Section 2.3).*/
  readonly errorId: string | undefined;
  /** Response Retry-After (secs); not with or not with seconds.*/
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

/** 401 details.reason (08 Section 2.3); no or unknown press invalid. */
export function unauthenticatedReason(error: ApiError): UnauthenticatedReason {
  const reason = error.details?.['reason'];
  return UNAUTHENTICATED_REASONS.find((known) => known === reason) ?? 'invalid';
}

/** Not 2xx Response: Form 2.3 is reproduced, either (e.g., middle level pages) or bad_response. */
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
