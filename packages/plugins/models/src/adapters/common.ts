// 两个写法适配器共用的部分：错误体归类（03 第 6.1 节）、目录的 errorRules、用量自检（11.1）、SSE 读取层的产出转成 SseEvent。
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

/** 解析不了或不是对象时为 undefined。 */
export function parseObject(text: string): JsonObject | undefined {
  const parsed = parseJson(text, json());
  return parsed.ok ? asObject(parsed.value) : undefined;
}

export function toSseEvent(item: SseItem): SseEvent {
  if (item.kind === 'comment') return { comment: item.text };
  return item.event === '' ? { data: item.data } : { event: item.event, data: item.data };
}

/** 6.1 的状态码一栏；429 再看错误码分出 quota。 */
export function kindOfStatus(status: number): ModelFailureKind {
  if (status === 401 || status === 403) return 'auth';
  if (status === 402) return 'quota';
  if (status === 429) return 'rate_limit';
  if (status === 404) return 'not_found';
  if (status === 400 || status === 409 || status === 413 || status === 422) return 'invalid_request';
  if (status === 500 || status === 502 || status === 503 || status === 504 || status === 529) return 'overloaded';
  return 'http';
}

// 6.1 quota 一行：“429 且错误码表示额度用完”。各家的码未逐一核实（V-03-6），先收 OpenAI 与 Anthropic 文档里出现过的。
const QUOTA_CODES = ['insufficient_quota', 'billing_hard_limit_reached', 'billing_error', 'credit_balance_too_low', 'spend_limit_exceeded'];

/** 两种写法错误体里 error.type、error.code 的常见值（protocols.md 1.A、1.B）；不认识的返回 undefined。 */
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

/** retry-after-ms 优先；retry-after 只认秒数（HTTP 日期要读时钟，交给退避的默认值）。 */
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

/** 错误体里的 error 对象：Anthropic 是 {type:'error', error:{type,message}}，OpenAI Chat 是 {error:{message,type,code}}。 */
export function errorObjectOf(body: JsonObject | undefined): JsonObject | undefined {
  return asObject(body?.['error']);
}

/** 错误码取 error.code（字符串）优先，其次 error.type。 */
export function providerCodeOf(err: JsonObject | undefined): string | undefined {
  return asString(err?.['code']) ?? asString(err?.['type']);
}

/** 非 2xx 的响应：状态码定大类，错误码再细分；消息取错误体里的 message，没有就写状态码。 */
export function classifyHttp(status: number, headers: HeaderMap, body: string): ProviderErrorInfo {
  const parsed = parseObject(body);
  const err = errorObjectOf(parsed);
  const code = providerCodeOf(err);
  const codes = [asString(err?.['code']), asString(err?.['type'])].filter((c): c is string => c !== undefined);
  let kind = kindOfStatus(status);
  if (status === 429 && codes.some((c) => QUOTA_CODES.includes(c))) kind = 'quota';
  // 4.1 末条：2xx 却回了 JSON 错误体，状态码说明不了什么，只看错误码。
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

/** 目录条目的 errorRules（8.1）按顺序比对，第一条全部条件都满足的定 kind；都不满足原样返回。 */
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

/** 03 第 2.1 节规则 2：回传块只发回同一服务商、同一模型、同一写法，其余整段去掉（不转成文字），由模型接入在交给适配器前做。 */
export function stripForeignReplay(req: ModelRequest, target: ResolvedTarget, wireFormat: ProtocolId): ModelRequest {
  const own = (r: ReasoningReplay): boolean => r.wireFormat === wireFormat && r.providerId === target.providerId && r.modelId === target.modelId;
  const messages = req.messages.map((m) => ({
    ...m,
    content: m.content.flatMap((p): ContentPart[] => (p.type !== 'reasoning' || p.replay === undefined || own(p.replay) ? [p] : [])),
  }));
  return { ...req, messages: messages.filter((m) => m.content.length > 0) };
}

/**
 * 这条助手消息的推理回传块要不要发（7.1 的 reasoning.replay）。暂定：能力未知（null）按 tool_turns 处理，只在带工具调用的轮次发回，
 * 那是 DeepSeek、Anthropic 续调工具时都要求的最小范围。
 */
export function sendReplay(caps: EffectiveCapabilities, message: ModelMessage): boolean {
  const policy = caps.reasoning.replay;
  if (policy === 'never') return false;
  if (policy === 'all_turns') return true;
  return message.content.some((p) => p.type === 'tool_call');
}

/** 11.1 的两条自检：违反时原样留着并记 anomaly。 */
export function checkUsage(u: Usage): Usage {
  const anomalies: string[] = [];
  if (u.input < u.cacheRead + u.cacheWrite) anomalies.push('cache_exceeds_input');
  if (u.output < u.reasoning) anomalies.push('reasoning_exceeds_output');
  return anomalies.length === 0 ? u : { ...u, anomalies };
}
