// Part of the two writing adapters shared: Misuse group (03 Section 6.1), table of contents errorRules, self-checking (11.1)SSE Read layer output to SseEvent.
import type {
  CatalogProvider, ContentPart, EffectiveCapabilities, HeaderMap, ModelMessage, ModelRequest, ProviderErrorInfo, ReasoningReplay,
  ResolvedTarget, SseEvent,
} from '@product/contracts';
import { json, parseJson, type BlobRef, type JsonValue, type ModelFailureKind, type ProtocolId, type Usage } from '@product/protocol';
import type { SseItem } from '../sse.js';

export type JsonObject = { readonly [key: string]: JsonValue };

export function asObject(v: JsonValue | undefined): JsonObject | undefined {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? v : undefined;
}
export function asString(v: JsonValue | undefined): string | undefined {
  return typeof v === 'string' ? v : undefined;
}
export function asCount(v: JsonValue | undefined): number | undefined {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : undefined;
}
export function asArray(v: JsonValue | undefined): readonly JsonValue[] | undefined {
  return Array.isArray(v) ? v : undefined;
}

/** If you can't parse or not the object, undefined. */
export function parseObject(text: string): JsonObject | undefined {
  const parsed = parseJson(text, json());
  return parsed.ok ? asObject(parsed.value) : undefined;
}

export function toSseEvent(item: SseItem): SseEvent {
  if (item.kind === 'comment') return { comment: item.text };
  return item.event === '' ? { data: item.data } : { event: item.event, data: item.data };
}

/** 6.1 Status code column; 429, read the error code quota. */
export function kindOfStatus(status: number): ModelFailureKind {
  if (status === 401 || status === 403) return 'auth';
  if (status === 402) return 'quota';
  if (status === 429) return 'rate_limit';
  if (status === 404) return 'not_found';
  if (status === 400 || status === 409 || status === 413 || status === 422) return 'invalid_request';
  if (status === 500 || status === 502 || status === 503 || status === 504 || status === 529) return 'overloaded';
  return 'http';
}

// 6.1 quota Line one: "429, and wrong code means the amount is exhausted." The codes of the families are not verified individually.V-03-6 I'll take it first.OpenAI and Anthropic It's been in the document.
const QUOTA_CODES = ['insufficient_quota', 'billing_hard_limit_reached', 'billing_error', 'credit_balance_too_low', 'spend_limit_exceeded'];

/** In both lingo-methods.error.type, error.code Common value (%2)protocols.md 1.A,1.B); return unknown undefined. */
export function kindOfErrorCode(code: string): ModelFailureKind | undefined {
  if (QUOTA_CODES.includes(code)) return 'quota';
  switch (code) {
    case 'overloaded_error': case 'api_error': case 'server_error': return 'overloaded';
    case 'rate_limit_error': case 'rate_limit_exceeded': return 'rate_limit';
    case 'authentication_error': case 'permission_error': case 'invalid_api_key': return 'auth';
    case 'not_found_error': case 'model_not_found': return 'not_found';
    case 'invalid_request_error': case 'request_too_large': return 'invalid_request';
    case 'timeout_error': return 'timeout';
    default: return undefined;
  }
}

function header(headers: HeaderMap, name: string): string | undefined {
  const hit = Object.keys(headers).find((k) => k.toLowerCase() === name);
  return hit === undefined ? undefined : headers[hit];
}

/** retry-after-ms Priority; retry-after Only seconds (%2)HTTP Date reads the clock, gives the default value of the retreat)*/
export function retryAfterMs(headers: HeaderMap): number | undefined {
  const ms = Number(header(headers, 'retry-after-ms'));
  if (Number.isFinite(ms) && ms >= 0 && header(headers, 'retry-after-ms') !== undefined) return Math.round(ms);
  const raw = header(headers, 'retry-after');
  if (raw === undefined || !/^\d+(\.\d+)?$/.test(raw.trim())) return undefined;
  return Math.round(Number(raw) * 1000);
}

export function requestIdOf(headers: HeaderMap): string | undefined {
  return header(headers, 'request-id') ?? header(headers, 'x-request-id');
}

/** In the wrong body.error Object: Anthropic Yes type:'error', error:{type, message}}, OpenAI Chat Yes error:{message, type, code}}. */
export function errorObjectOf(body: JsonObject | undefined): JsonObject | undefined {
  return asObject(body?.['error']);
}

/** Error Code Fetching error.code (string) First, second error.type. */
export function providerCodeOf(err: JsonObject | undefined): string | undefined {
  return asString(err?.['code']) ?? asString(err?.['type']);
}

/** Not 2xx Response: state code large, error code subdivided; message-taker message Write the status code if you don't have it.*/
export function classifyHttp(status: number, headers: HeaderMap, body: string): ProviderErrorInfo {
  const parsed = parseObject(body);
  const err = errorObjectOf(parsed);
  const code = providerCodeOf(err);
  const codes = [asString(err?.['code']), asString(err?.['type'])].filter((c): c is string => c !== undefined);
  let kind = kindOfStatus(status);
  if (status === 429 && codes.some((c) => QUOTA_CODES.includes(c))) kind = 'quota';
  // 4.1 End of article: 2xx But I did.JSON Wrong body, state code doesn't mean anything. Just wrong number.
  if (status >= 200 && status < 300) kind = codes.map(kindOfErrorCode).find((k) => k !== undefined) ?? 'http';
  const message = asString(err?.['message']) ?? `服务返回 HTTP ${status}`;
  const retry = retryAfterMs(headers);
  const requestId = requestIdOf(headers) ?? asString(parsed?.['request_id']);
  return {
    kind, status, message,
    ...(code === undefined ? {} : { providerCode: code }),
    ...(retry === undefined ? {} : { retryAfterMs: retry }),
    ...(requestId === undefined ? {} : { requestId }),
  };
}

export type ErrorRule = NonNullable<CatalogProvider['errorRules']>[number];

/** Table of contents errorRules (8.1) By order, all conditions of Article 1 are met kind;does not satisfy the same return.*/
export function applyErrorRules(info: ProviderErrorInfo, rules: readonly ErrorRule[]): ProviderErrorInfo {
  const hit = rules.find((r) => (r.status === undefined || r.status === info.status)
    && (r.code === undefined || r.code === info.providerCode)
    && (r.messageIncludes === undefined || info.message.includes(r.messageIncludes)));
  return hit === undefined ? info : { ...info, kind: hit.kind };
}

export function imagesOf(req: ModelRequest): BlobRef[] {
  const out: BlobRef[] = [];
  for (const m of req.messages) {
    for (const p of m.content) {
      if (p.type === 'image') out.push(p.image);
      else if (p.type === 'tool_result') for (const c of p.content) if (c.type === 'image') out.push(c.image);
    }
  }
  return out;
}

/** 03 Section 2.1: Returning message to the same service provider only, same model, same writing, removal of the rest of the entire paragraph (not text), model access before delivery to adapter.*/
export function stripForeignReplay(req: ModelRequest, target: ResolvedTarget, wireFormat: ProtocolId): ModelRequest {
  const own = (r: ReasoningReplay): boolean => r.wireFormat === wireFormat && r.providerId === target.providerId && r.modelId === target.modelId;
  const messages = req.messages.map((m) => ({
    ...m,
    content: m.content.flatMap((p): ContentPart[] => (p.type !== 'reasoning' || p.replay === undefined || own(p.replay) ? [p] : [])),
  }));
  return { ...req, messages: messages.filter((m) => m.content.length > 0) };
}

/**
 * Should this assistant's reasoning be sent back?reasoning.replay...tentative: unknown capacity ()null Press tool_turns Processing, only re-offends with the wheel with the tools.
 * That's...DeepSeek, Anthropic The minimum range required to re-commend the tool.
 */
export function sendReplay(caps: EffectiveCapabilities, message: ModelMessage): boolean {
  const policy = caps.reasoning.replay;
  if (policy === 'never') return false;
  if (policy === 'all_turns') return true;
  return message.content.some((p) => p.type === 'tool_call');
}

/** 11.1 Self-examination: keep the same as before when the violation occurred anomaly. */
export function checkUsage(u: Usage): Usage {
  const anomalies: string[] = [];
  if (u.input < u.cacheRead + u.cacheWrite) anomalies.push('cache_exceeds_input');
  if (u.output < u.reasoning) anomalies.push('reasoning_exceeds_output');
  return anomalies.length === 0 ? u : { ...u, anomalies };
}
