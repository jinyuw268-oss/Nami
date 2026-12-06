// Response to physical appearance (08 Section 2.1, 2.2): Each API head of response belt; error press 2.3; 429 with 503 band Retry-After (secs), 401 strip WWW-Authenticate.
import { API_VERSION, errorResponse, type ErrorExtra, type ErrorResponse, type GeneralErrorCode, type JsonValue } from '@product/protocol';

/** text It's already coded.JSON Body (the frame of the long-duration inquiry is not pressed JsonValue (a) Type of travel; bytes is the page file, type in headers Yes.bytes or text I don't want to see it.body. */
export interface ApiResponse {
  readonly status: number; readonly headers: Readonly<Record<string, string>>; readonly body?: JsonValue; readonly text?: string; readonly bytes?: Uint8Array;
}

export const API_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'X-Api-Version': String(API_VERSION),
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
});

export function jsonResponse(status: number, body: JsonValue, headers: Readonly<Record<string, string>> = {}): ApiResponse {
  return { status, headers: { ...API_HEADERS, ...headers }, body };
}

export function jsonText(status: number, text: string, headers: Readonly<Record<string, string>> = {}): ApiResponse {
  return { status, headers: { ...API_HEADERS, ...headers }, text };
}

/** ErrorResponse It's...details Yes.unknown The type on the client side, it's only here.JSON It's worth writing.*/
function bodyOf(error: ErrorResponse): JsonValue {
  const { code, message, retryable, details, errorId } = error.body.error;
  const out: Record<string, JsonValue> = { code, message, retryable };
  if (details !== undefined) out['details'] = toJson(details);
  if (errorId !== undefined) out['errorId'] = errorId;
  return { error: out };
}

function toJson(details: Record<string, unknown>): JsonValue {
  const out: Record<string, JsonValue> = {};
  for (const [key, value] of Object.entries(details)) if (isJson(value)) out[key] = value;
  return out;
}

function isJson(value: unknown): value is JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJson);
  return typeof value === 'object' && Object.values(value).every(isJson);
}

export function fromError(error: ErrorResponse, retryAfterMs?: number): ApiResponse {
  const headers: Record<string, string> = {};
  if (error.status === 401) headers['WWW-Authenticate'] = 'Bearer';
  if (retryAfterMs !== undefined) headers['Retry-After'] = String(Math.max(1, Math.ceil(retryAfterMs / 1000)));
  return jsonResponse(error.status, bodyOf(error), headers);
}

export function failure(code: GeneralErrorCode, message: string, extra: ErrorExtra & { retryAfterMs?: number } = {}): ApiResponse {
  const { retryAfterMs, ...rest } = extra;
  return fromError(errorResponse(code, message, rest), retryAfterMs);
}
