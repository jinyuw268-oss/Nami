// The type of data to be used for a single model call is defined as 03 (Section 2.1, 2.2, 3.2, 5.2, 6.1, 6.2).model.ts Quote and transfer.
import type { ToolCallId } from '../../ids.js';
import { array, integer, literal, named, object, oneOf, optional, refine, string, union, type JsonValue, type Schema } from '../../schema.js';

const count = integer({ min: 0 });

/** Write marking (03 Section 3.2): WireFormat 3 values (Section 6.3 of 00), with plugins ext.:: And for testing test.scripted. */
export type ProtocolId = 'openai_chat' | 'openai_responses' | 'anthropic_messages' | `ext.${string}` | 'test.scripted';
export const protocolId: Schema<ProtocolId> = named('ProtocolId', union(
  oneOf(['openai_chat', 'openai_responses', 'anthropic_messages', 'test.scripted']),
  refine(string(), 'ext.<插件写法>（03 第 3.2 节）', (value: string): value is `ext.${string}` => value.startsWith('ext.') && value.length > 'ext.'.length),
));

/** Logo slot (03 Section 2.1) to equal value OpenAI It's...reasoning_effort. */
export const REASONING_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];
export const reasoningEffort: Schema<ReasoningEffort> = named('ReasoningEffort', oneOf(REASONING_EFFORTS));

/** Reason for discontinuation (Section 2.2 of 03.*/
export const STOP_REASONS = ['end', 'tool_calls', 'max_tokens', 'stop_sequence', 'refused', 'content_filter', 'other'] as const;
export type StopReason = (typeof STOP_REASONS)[number];
export const stopReason: Schema<StopReason> = named('StopReason', oneOf(STOP_REASONS));

/** Failure classification (seventeen values in Section 6.1).*/
export const MODEL_FAILURE_KINDS = [
  'network', 'timeout', 'rate_limit', 'overloaded', 'quota', 'auth', 'not_found', 'invalid_request', 'context_overflow', 'refused',
  'protocol', 'http', 'missing_credentials', 'config_incomplete', 'capability_missing', 'cancelled', 'interrupted',
] as const;
export type ModelFailureKind = (typeof MODEL_FAILURE_KINDS)[number];
export const modelFailureKind: Schema<ModelFailureKind> = named('ModelFailureKind', oneOf(MODEL_FAILURE_KINDS));

/** Timeout (03 Section 6.2), milliseconds.*/
export interface ModelTimeouts { connectMs: number; noResponseMs: number; firstOutputMs: number; totalMs: number }
export const modelTimeouts: Schema<ModelTimeouts> = named('ModelTimeouts', object({
  connectMs: count, noResponseMs: count, firstOutputMs: count, totalMs: count,
}));
/** Service provider, only a few are written in the configuration of the model as different from the default (03 Section 8.3)Partial<ModelTimeouts>). */
export const partialModelTimeouts: Schema<Partial<ModelTimeouts>> = object({
  connectMs: optional(count), noResponseMs: optional(count), firstOutputMs: optional(count), totalMs: optional(count),
});

/** Parameters actually issued (Section 5.2.03)toolChoice Same ModelRequest['toolChoice'] (03 Section 2.1)*/
export interface SentParams {
  maxOutputTokens: number; reasoningEffort?: ReasoningEffort | 'off'; toolChoice?: 'auto' | 'none' | 'required' | { name: string };
  tools: number; images: number;
  dropped: string[];
  unverified: ('images' | 'tools')[];
  imageFixes?: { converted: number; resized: number; replaced: number };   // Formatted, reduced, changed to the number of photo sheets of the text (03 Section 2.1); all 0-hours; stage 2
}
export const sentParams: Schema<SentParams> = named('SentParams', object({
  maxOutputTokens: count, reasoningEffort: optional(union(reasoningEffort, literal('off'))),
  toolChoice: optional(union(oneOf(['auto', 'none', 'required']), object({ name: string({ minLength: 1 }) }))),
  tools: count, images: count, dropped: array(string()), unverified: array(oneOf(['images', 'tools'])),
  imageFixes: optional(object({ converted: count, resized: count, replaced: count })),
}));

/** The parsed tool call (03 Section 2.2). Only status=ok Time args It's worth it.*/
export interface ParsedToolCall {
  toolCallId: ToolCallId; providerCallId: string; name: string;
  argsText: string; args: JsonValue | null;
  status: 'ok' | 'invalid_json' | 'not_object' | 'incomplete' | 'too_large' | 'unknown_tool';
}
