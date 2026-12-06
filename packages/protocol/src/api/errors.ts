// The error format of the interface and the general error code (08 Section 2.3). Field code ("areas. reason") are registered by the attribution chapter, and only the type and state code are defined here.
import { boolean, json, named, object, optional, record, string, type JsonValue, type Schema } from '../schema.js';

export interface ApiErrorBody {
  error: {
    code: string;                 // The program is judged by it: common code is available.API_ERRORS, field code is as follows: "approval.already_resolved"
    message: string;              // Chinese, only for people.
    retryable: boolean;
    details?: Record<string, unknown>;
    errorId?: string;             // Only 500: correspond to service-end logs, without internal details
  };
}

/** 08 Common code for Section 2.3: HTTP Status and retry. Comment: details There's a deal.*/
export const API_ERRORS = Object.freeze({
  unauthenticated: { status: 401, retryable: false },                 // details.reason: UNAUTHENTICATED_REASONS;bands WWW-Authenticate: Bearer
  invalid_login_code: { status: 401, retryable: false },
  insufficient_scope: { status: 403, retryable: false },
  answer_not_allowed_for_device: { status: 403, retryable: false },   // details.reason: answer_kind or hardening
  credential_not_allowed_here: { status: 403, retryable: false },
  bad_host: { status: 403, retryable: false },
  bad_origin: { status: 403, retryable: false },
  pairing_failed: { status: 403, retryable: false },                  // The loss was rejected or timed out: details.reason Yes denied, timeout
  pairing_busy: { status: 409, retryable: false },
  lan_disabled: { status: 409, retryable: false },
  cursor_ahead: { status: 409, retryable: false },
  command_in_progress: { status: 409, retryable: true },
  idempotency_key_required: { status: 400, retryable: false },
  idempotency_key_reused: { status: 422, retryable: false },
  invalid_json: { status: 400, retryable: false },
  invalid_body: { status: 422, retryable: false },                    // details.fields Item-by-item description
  unsupported_media_type: { status: 415, retryable: false },
  payload_too_large: { status: 413, retryable: false },
  secret_in_text: { status: 422, retryable: false },                  // details Just which field, not worth.
  owner_declined: { status: 409, retryable: false },
  owner_confirm_expired: { status: 409, retryable: false },
  owner_confirm_busy: { status: 409, retryable: false },
  owner_confirm_unavailable: { status: 409, retryable: false },
  dialog_unavailable: { status: 409, retryable: false },
  default_model_not_set: { status: 409, retryable: false },
  default_model_unavailable: { status: 409, retryable: false },       // details.problems Take 03 ModelSummary.problems
  scratch_in_use: { status: 409, retryable: false },
  root_tasks_running: { status: 409, retryable: false },
  phone_images_disabled: { status: 403, retryable: false },
  not_found: { status: 404, retryable: false },
  method_not_allowed: { status: 405, retryable: false },
  rate_limited: { status: 429, retryable: true },                     // 429. All-in-all.Retry-After
  locked_out: { status: 429, retryable: true },
  too_many_streams: { status: 429, retryable: true },
  service_unavailable: { status: 503, retryable: true },              // details.state- Yeah.Retry-After
  not_implemented: { status: 501, retryable: false },
  internal: { status: 500, retryable: true },                         // - Yeah.errorId
  unsupported: { status: 501, retryable: false },                     // This version of the operation is not supported (in exchange for an unprotected position holder, clear the history)
  forbidden: { status: 403, retryable: false },                       // Collaborative programming ruled the sponsor off-limits; the scope of evidence was still inadequate insufficient_scope
} as const);

export type GeneralErrorCode = keyof typeof API_ERRORS;

/** 401 unauthenticated It's...details.reason (08 Section 2.3)*/
export const UNAUTHENTICATED_REASONS = Object.freeze(['missing', 'invalid', 'expired', 'revoked'] as const);
export type UnauthenticatedReason = (typeof UNAUTHENTICATED_REASONS)[number];

const IGNORE_UNKNOWN = { unknownKeys: 'ignore' } as const;

/** Response adds fields (08 Section 2.1), so both layers ignore unknown fields.*/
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

/** Field refusal to map (08 Section 2.3): pre-conditions not met (guard refusal) 409, parameters not satisfactory 422, target not available 404.*/
export const DOMAIN_ERROR_STATUS = Object.freeze({ guard: 409, invalid: 422, not_found: 404 } as const);
export type DomainErrorKind = keyof typeof DOMAIN_ERROR_STATUS;

export interface ErrorResponse { status: number; body: ApiErrorBody }
export interface ErrorExtra { details?: Record<string, JsonValue>; errorId?: string }

export function errorResponse(code: GeneralErrorCode, message: string, extra: ErrorExtra = {}): ErrorResponse {
  const { status, retryable } = API_ERRORS[code];
  return { status, body: { error: { code, message, retryable, ...extra } } };
}

/** Field code cannot be retried: the retrace or the same guard...the code is not written in the wrong way as a defect of the caller, and is thrown wrongly (CR-06). */
export function domainErrorResponse(code: string, kind: DomainErrorKind, message: string, extra: ErrorExtra = {}): ErrorResponse {
  if (!isDomainErrorCode(code)) throw new Error(`领域码要写成“领域.原因”（08 第 2.3 节），实际是 ${code}`);
  return { status: DOMAIN_ERROR_STATUS[kind], body: { error: { code, message, retryable: false, ...extra } } };
}
