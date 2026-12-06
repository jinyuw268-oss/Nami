// 本机接口的错误格式与通用错误码（08 第 2.3 节）。领域码（“领域.原因”）由归属章登记，这里只定写法和映射到哪个状态码。
import { boolean, json, named, object, optional, record, string, type JsonValue, type Schema } from '../schema.js';

export interface ApiErrorBody {
  error: {
    code: string;                 // 程序按它判断：通用码见 API_ERRORS，领域码形如 "approval.already_resolved"
    message: string;              // 中文，只给人看
    retryable: boolean;
    details?: Record<string, unknown>;
    errorId?: string;             // 只有 500：与服务端日志对应，不含内部细节
  };
}

/** 08 第 2.3 节的通用码：HTTP 状态与可否重试。注释是 details 里有约定的那几个。 */
export const API_ERRORS = Object.freeze({
  unauthenticated: { status: 401, retryable: false },                 // details.reason：UNAUTHENTICATED_REASONS；带 WWW-Authenticate: Bearer
  invalid_login_code: { status: 401, retryable: false },
  insufficient_scope: { status: 403, retryable: false },
  answer_not_allowed_for_device: { status: 403, retryable: false },   // details.reason：answer_kind 或 hardening
  credential_not_allowed_here: { status: 403, retryable: false },
  bad_host: { status: 403, retryable: false },
  bad_origin: { status: 403, retryable: false },
  pairing_failed: { status: 403, retryable: false },                  // 输对后被拒或超时：details.reason 为 denied、timeout
  pairing_busy: { status: 409, retryable: false },
  lan_disabled: { status: 409, retryable: false },
  cursor_ahead: { status: 409, retryable: false },
  command_in_progress: { status: 409, retryable: true },
  idempotency_key_required: { status: 400, retryable: false },
  idempotency_key_reused: { status: 422, retryable: false },
  invalid_json: { status: 400, retryable: false },
  invalid_body: { status: 422, retryable: false },                    // details.fields 逐项说明
  unsupported_media_type: { status: 415, retryable: false },
  payload_too_large: { status: 413, retryable: false },
  secret_in_text: { status: 422, retryable: false },                  // details 只说是哪个字段，不含值
  owner_declined: { status: 409, retryable: false },
  owner_confirm_expired: { status: 409, retryable: false },
  owner_confirm_busy: { status: 409, retryable: false },
  owner_confirm_unavailable: { status: 409, retryable: false },
  dialog_unavailable: { status: 409, retryable: false },
  default_model_not_set: { status: 409, retryable: false },
  default_model_unavailable: { status: 409, retryable: false },       // details.problems 取 03 的 ModelSummary.problems
  scratch_in_use: { status: 409, retryable: false },
  root_tasks_running: { status: 409, retryable: false },
  phone_images_disabled: { status: 403, retryable: false },
  not_found: { status: 404, retryable: false },
  method_not_allowed: { status: 405, retryable: false },
  rate_limited: { status: 429, retryable: true },                     // 429 一律带 Retry-After
  locked_out: { status: 429, retryable: true },
  too_many_streams: { status: 429, retryable: true },
  service_unavailable: { status: 503, retryable: true },              // details.state，带 Retry-After
  not_implemented: { status: 501, retryable: false },
  internal: { status: 500, retryable: true },                         // 带 errorId
  unsupported: { status: 501, retryable: false },                     // 这一版还不支持的操作（换不受保护位置的担任者、清空全部历史）
  forbidden: { status: 403, retryable: false },                       // 协作编排判定这个发起者不许做；凭据范围不够仍是 insufficient_scope
} as const);

export type GeneralErrorCode = keyof typeof API_ERRORS;

/** 401 unauthenticated 的 details.reason（08 第 2.3 节）。 */
export const UNAUTHENTICATED_REASONS = Object.freeze(['missing', 'invalid', 'expired', 'revoked'] as const);
export type UnauthenticatedReason = (typeof UNAUTHENTICATED_REASONS)[number];

const IGNORE_UNKNOWN = { unknownKeys: 'ignore' } as const;

/** 响应可以加字段（08 第 2.1 节），所以两层都忽略不认识的字段。 */
export const apiErrorBody: Schema<ApiErrorBody> = named('ApiErrorBody', object({
  error: object({
    code: string({ minLength: 1 }), message: string(), retryable: boolean(),
    details: optional(record(json())), errorId: optional(string({ minLength: 1 })),
  }, IGNORE_UNKNOWN),
}, IGNORE_UNKNOWN));

const DOMAIN_CODE = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;

export function isDomainErrorCode(code: string): boolean {
  return DOMAIN_CODE.test(code);
}

/** 领域拒绝怎么映射（08 第 2.3 节）：前置条件不满足（守卫拒绝）409，参数不合格 422，目标不存在 404。 */
export const DOMAIN_ERROR_STATUS = Object.freeze({ guard: 409, invalid: 422, not_found: 404 } as const);
export type DomainErrorKind = keyof typeof DOMAIN_ERROR_STATUS;

export interface ErrorResponse { status: number; body: ApiErrorBody }
export interface ErrorExtra { details?: Record<string, JsonValue>; errorId?: string }

export function errorResponse(code: GeneralErrorCode, message: string, extra: ErrorExtra = {}): ErrorResponse {
  const { status, retryable } = API_ERRORS[code];
  return { status, body: { error: { code, message, retryable, ...extra } } };
}

/** 领域码不可重试：重试遇到的还是同一个守卫。码的写法不对是调用方的缺陷，抛错（CR-06）。 */
export function domainErrorResponse(code: string, kind: DomainErrorKind, message: string, extra: ErrorExtra = {}): ErrorResponse {
  if (!isDomainErrorCode(code)) throw new Error(`领域码要写成“领域.原因”（08 第 2.3 节），实际是 ${code}`);
  return { status: DOMAIN_ERROR_STATUS[kind], body: { error: { code, message, retryable: false, ...extra } } };
}
