// 服务商配置（03 第 7.1、7.4、6.3、8.3 节）与连接测试报告（03 第 10.2 节）：provider.configured、provider.connection_tested 的数据。
// 只由 ../model.ts 引用并转出。
import { modelText, type EpochMs, type ModelText } from '../../envelope.js';
import { id, type ModelCallId } from '../../ids.js';
import {
  array, boolean, integer, json, literal, named, object, oneOf, optional, record, string, union, type JsonValue, type Schema,
} from '../../schema.js';
import { epochMs, nullable, packId, providerId, sha256Hex, type PackId, type ProviderId } from '../shared.js';
import { modelFailureKind, partialModelTimeouts, protocolId, reasoningEffort, type ModelFailureKind, type ModelTimeouts, type ProtocolId, type ReasoningEffort } from './call.js';
import { secretSlot, type SecretSlot } from './secret.js';
import { costEstimate, usage, type CostEstimate, type Usage } from './usage.js';

const count = integer({ min: 0 });
const nonEmpty = string({ minLength: 1 });

/** 模型能直接收的图片格式（03 第 2.1 节、7.1 节）；能力里没写 imageTypes 时只算 PNG、JPEG。 */
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];

/** 能力声明（03 第 7.1 节）：null 表示未知。 */
export interface ModelCapabilities {
  contextWindow: number | null;
  maxInputTokens?: number | null;
  maxOutputTokens: number | null;
  input: { images: boolean | null; imageTypes?: ImageType[]; maxImageEdgePx?: number | null; maxImageBytes?: number | null };
  tools: { supported: boolean | null; parallel: boolean | null; choice: boolean | null };
  reasoning: {
    supported: boolean | null; canTurnOff: boolean | null;
    efforts: ReasoningEffort[]; defaultEffort?: ReasoningEffort;
    streams: 'full' | 'summary' | 'none' | null;
    replay: 'all_turns' | 'tool_turns' | 'never' | null;
  };
  params: { temperature: boolean | null; topP: boolean | null; stop: boolean | null };
  caching: 'auto' | 'explicit' | 'none' | null;
  streamUsage: boolean | null;
}

const flag = nullable(boolean());
// 配置里的各层能力都是 Partial<ModelCapabilities>（03 第 8.3 节）。
const capabilityFields = {
  contextWindow: optional(nullable(count)), maxInputTokens: optional(nullable(count)), maxOutputTokens: optional(nullable(count)),
  input: optional(object({
    images: flag, imageTypes: optional(array(oneOf(IMAGE_TYPES))),
    maxImageEdgePx: optional(nullable(count)), maxImageBytes: optional(nullable(count)),
  })),
  tools: optional(object({ supported: flag, parallel: flag, choice: flag })),
  reasoning: optional(object({
    supported: flag, canTurnOff: flag, efforts: array(reasoningEffort), defaultEffort: optional(reasoningEffort),
    streams: nullable(oneOf(['full', 'summary', 'none'])), replay: nullable(oneOf(['all_turns', 'tool_turns', 'never'])),
  })),
  params: optional(object({ temperature: flag, topP: flag, stop: flag })),
  caching: optional(nullable(oneOf(['auto', 'explicit', 'none']))),
  streamUsage: optional(flag),
};
const partialCapabilities: Schema<Partial<ModelCapabilities>> = object(capabilityFields);

/** 兼容性开关（03 第 7.4 节）。 */
export interface CompatFlags {
  authHeader: 'bearer' | 'x-api-key' | { custom: string };
  systemRole: 'system' | 'developer'; maxTokensField: 'max_tokens' | 'max_completion_tokens';
  sendToolChoice: boolean;
  parallelToolCalls: 'true' | 'false' | 'omit';
  streamUsage: boolean; reasoningField: 'reasoning_content' | 'none';
  anthropicVersion: string | null; cacheBreakpoints: boolean;
  includeEncryptedReasoning: boolean;
  extraHeaders: Record<string, string>;
  extraBody: Record<string, JsonValue>;
  recordRaw: boolean;
}
// 配置里只存与目录默认不同的项（03 第 8.3 节 Partial<CompatFlags>）。
const partialCompat: Schema<Partial<CompatFlags>> = object({
  authHeader: optional(union(oneOf(['bearer', 'x-api-key']), object({ custom: nonEmpty }))),
  systemRole: optional(oneOf(['system', 'developer'])), maxTokensField: optional(oneOf(['max_tokens', 'max_completion_tokens'])),
  sendToolChoice: optional(boolean()), parallelToolCalls: optional(oneOf(['true', 'false', 'omit'])),
  streamUsage: optional(boolean()), reasoningField: optional(oneOf(['reasoning_content', 'none'])),
  anthropicVersion: optional(nullable(string())), cacheBreakpoints: optional(boolean()), includeEncryptedReasoning: optional(boolean()),
  extraHeaders: optional(record(string())), extraBody: optional(record(json())), recordRaw: optional(boolean()),
});

/** 自动重试的表（03 第 6.3 节）。 */
export type RetryPolicy =
  Record<'network' | 'network_after_output' | 'rate_limit' | 'overloaded', { max: number; delaysMs: number[] }>
  & { jitterPermille: number; maxServerWaitMs: number };
const retryRow = optional(object({ max: count, delaysMs: array(count) }));
const partialRetry: Schema<Partial<RetryPolicy>> = object({
  network: retryRow, network_after_output: retryRow, rate_limit: retryRow, overloaded: retryRow,
  jitterPermille: optional(count), maxServerWaitMs: optional(count),
});

/** 服务商配置（03 第 8.3 节）。defaultAvatar 是 09 的 PackId；自定义接口的 brand 为 'other'、defaultAvatar 为 null。 */
export interface ProviderConfig {
  providerId: ProviderId; displayName: string; kind: 'cloud' | 'local' | 'other'; enabled: boolean;
  origin: { catalog: ProviderId; catalogVersion: string } | 'custom';
  brand: string; defaultAvatar: PackId | null;
  wireFormat: ProtocolId; baseUrl: string;
  auth: { scheme: 'none' } | { scheme: 'api_key'; secretSlot: SecretSlot } | { scheme: 'oauth' };
  compat: Partial<CompatFlags>;
  timeouts?: Partial<ModelTimeouts>; retry?: Partial<RetryPolicy>;
  models: {
    modelId: string; displayName: string; aliases?: string[]; enabled: boolean; timeouts?: Partial<ModelTimeouts>;
    caps: { catalog?: Partial<ModelCapabilities>; discovered?: Partial<ModelCapabilities> & { at: EpochMs }; user?: Partial<ModelCapabilities> };
  }[];
}

const providerConfigFields = {
  providerId, displayName: string(), kind: oneOf(['cloud', 'local', 'other']), enabled: boolean(),
  origin: union(object({ catalog: providerId, catalogVersion: nonEmpty }), literal('custom')),
  // defaultAvatar 是 09 的 PackId（shared.ts）。
  brand: string(), defaultAvatar: nullable(packId),
  wireFormat: protocolId, baseUrl: nonEmpty,
  auth: union(object({ scheme: literal('none') }), object({ scheme: literal('api_key'), secretSlot }), object({ scheme: literal('oauth') })),
  compat: partialCompat,
  timeouts: optional(partialModelTimeouts), retry: optional(partialRetry),
  models: array(object({
    modelId: nonEmpty, displayName: string(), aliases: optional(array(nonEmpty)), enabled: boolean(), timeouts: optional(partialModelTimeouts),
    caps: object({
      catalog: optional(partialCapabilities), discovered: optional(object({ ...capabilityFields, at: epochMs })), user: optional(partialCapabilities),
    }),
  })),
};
export const providerConfig: Schema<ProviderConfig> = named('ProviderConfig', object(providerConfigFields));

/** provider.configured 的数据：完整的配置加 configHash（03 第 8.3 节），每次保存一条完整快照。 */
export interface ProviderConfiguredData extends ProviderConfig { configHash: string }
// 暂定：configHash 是“规范化后的摘要”（03 第 8.3 节），写法照 01 第 2.1 节 的 SHA-256 小写十六进制；connectionTestReport 同。
export const providerConfiguredData: Schema<ProviderConfiguredData> = object({ ...providerConfigFields, configHash: sha256Hex });

/**
 * 连接测试报告（03 第 10.2 节）：provider.connection_tested 的数据就是它。observed 是模型实际回的话，截到 200 字。
 * message 只在 error 时、服务商在错误体或错误帧里写了话才有：原话，已保存的密钥替换掉，截到 200 字。
*/
export interface ConnectionTestReport {
  providerId: ProviderId; modelId: string; configHash: string; at: EpochMs; usage: Usage; cost: CostEstimate | null;
  results: Record<'stream' | 'tools' | 'images', {
    outcome: 'pass' | 'fail' | 'error' | 'skipped';
    callIds: ModelCallId[]; failure?: ModelFailureKind; observed?: ModelText; hint?: string; message?: string;
  }>;
}

// 暂定：03 第 10.2 节把 observed 写成 string，但它是“模型实际回了什么”，按 01 第 2.2 节模型写的文字用 ModelText。
const testResult = object({
  outcome: oneOf(['pass', 'fail', 'error', 'skipped']), callIds: array(id('mdl')), failure: optional(modelFailureKind),
  observed: optional(modelText), hint: optional(string()), message: optional(string()),
});
export const connectionTestReport: Schema<ConnectionTestReport> = named('ConnectionTestReport', object({
  providerId, modelId: nonEmpty, configHash: sha256Hex, at: epochMs, usage, cost: nullable(costEstimate),
  results: object({ stream: testResult, tools: testResult, images: testResult }),
}));
