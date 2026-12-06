// 响应的外形（08 第 2.1、2.2 节）：每个 API 响应带的头；错误体按 2.3；429 与 503 带 Retry-After（秒），401 带 WWW-Authenticate。
import { API_VERSION, errorResponse, type ErrorExtra, type ErrorResponse, type GeneralErrorCode, type JsonValue } from '@product/protocol';

/** text 是已经编码好的 JSON 体（长轮询的帧不按 JsonValue 走类型）；bytes 是页面文件，类型在 headers 里。有 bytes 或 text 就不看 body。 */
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

/** ErrorResponse 的 details 是 unknown（客户端那一侧的类型），这里只放 JSON 能写出的值。 */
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
