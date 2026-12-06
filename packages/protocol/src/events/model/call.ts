// 一次模型调用的事件要用的、归 03 的数据类型（03 第 2.1、2.2、3.2、5.2、6.1、6.2 节）。只由 ../model.ts 引用并转出。
import type { ToolCallId } from '../../ids.js';
import { array, integer, literal, named, object, oneOf, optional, refine, string, union, type JsonValue, type Schema } from '../../schema.js';

const count = integer({ min: 0 });

/** 写法标识（03 第 3.2 节）：WireFormat 的三个值（00 第 6.3 节），加插件写法 ext.* 和测试用的 test.scripted。 */
export type ProtocolId = 'openai_chat' | 'openai_responses' | 'anthropic_messages' | `ext.${string}` | 'test.scripted';
export const protocolId: Schema<ProtocolId> = named('ProtocolId', union(
  oneOf(['openai_chat', 'openai_responses', 'anthropic_messages', 'test.scripted']),
  refine(string(), 'ext.<插件写法>（03 第 3.2 节）', (value: string): value is `ext.${string}` => value.startsWith('ext.') && value.length > 'ext.'.length),
));

/** 推理档位（03 第 2.1 节），取值同 OpenAI 的 reasoning_effort。 */
export const REASONING_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];
export const reasoningEffort: Schema<ReasoningEffort> = named('ReasoningEffort', oneOf(REASONING_EFFORTS));

/** 停止原因（03 第 2.2 节）。 */
export const STOP_REASONS = ['end', 'tool_calls', 'max_tokens', 'stop_sequence', 'refused', 'content_filter', 'other'] as const;
export type StopReason = (typeof STOP_REASONS)[number];
export const stopReason: Schema<StopReason> = named('StopReason', oneOf(STOP_REASONS));

/** 失败分类（03 第 6.1 节的十七个值）。 */
export const MODEL_FAILURE_KINDS = [
  'network', 'timeout', 'rate_limit', 'overloaded', 'quota', 'auth', 'not_found', 'invalid_request', 'context_overflow', 'refused',
  'protocol', 'http', 'missing_credentials', 'config_incomplete', 'capability_missing', 'cancelled', 'interrupted',
] as const;
export type ModelFailureKind = (typeof MODEL_FAILURE_KINDS)[number];
export const modelFailureKind: Schema<ModelFailureKind> = named('ModelFailureKind', oneOf(MODEL_FAILURE_KINDS));

/** 超时（03 第 6.2 节），毫秒。 */
export interface ModelTimeouts { connectMs: number; noResponseMs: number; firstOutputMs: number; totalMs: number }
export const modelTimeouts: Schema<ModelTimeouts> = named('ModelTimeouts', object({
  connectMs: count, noResponseMs: count, firstOutputMs: count, totalMs: count,
}));
/** 服务商、模型的配置里只写与默认不同的几项（03 第 8.3 节 Partial<ModelTimeouts>）。 */
export const partialModelTimeouts: Schema<Partial<ModelTimeouts>> = object({
  connectMs: optional(count), noResponseMs: optional(count), firstOutputMs: optional(count), totalMs: optional(count),
});

/** 实际发出的参数（03 第 5.2 节）。toolChoice 同 ModelRequest['toolChoice']（03 第 2.1 节）。 */
export interface SentParams {
  maxOutputTokens: number; reasoningEffort?: ReasoningEffort | 'off'; toolChoice?: 'auto' | 'none' | 'required' | { name: string };
  tools: number; images: number;
  dropped: string[];
  unverified: ('images' | 'tools')[];
  imageFixes?: { converted: number; resized: number; replaced: number };   // 转了格式、缩小了、换成文字的图片张数（03 第 2.1 节）；都是 0 时不写；阶段 2
}
export const sentParams: Schema<SentParams> = named('SentParams', object({
  maxOutputTokens: count, reasoningEffort: optional(union(reasoningEffort, literal('off'))),
  toolChoice: optional(union(oneOf(['auto', 'none', 'required']), object({ name: string({ minLength: 1 }) }))),
  tools: count, images: count, dropped: array(string()), unverified: array(oneOf(['images', 'tools'])),
  imageFixes: optional(object({ converted: count, resized: count, replaced: count })),
}));

/** 解析出的工具调用（03 第 2.2 节）。只有 status=ok 时 args 有值。 */
export interface ParsedToolCall {
  toolCallId: ToolCallId; providerCallId: string; name: string;
  argsText: string; args: JsonValue | null;
  status: 'ok' | 'invalid_json' | 'not_object' | 'incomplete' | 'too_large' | 'unknown_tool';
}
