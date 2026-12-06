// Service provider configuration (Section 7.1, 7.4, 6.3, 8.3) and connection test report (Section 10.2): provider.configured, provider.connection_tested The data.
// Only by../model.ts Quote and transfer.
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

/** Photo format for which the model can receive directly (03 Section 2.1, Section 7.1); not included in the capability imageTypes Time only PNG, JPEG. */
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];

/** Statement of capability (Section 7.1): null It's not known.*/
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
// The capabilities in the configuration are all layers.Partial<ModelCapabilities> (Section 8.3 of 03)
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

/** Compatibility switches (03 Section 7.4.)*/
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
// Only entries in the configuration are stored different from the directory default (03 § 8.3)Partial<CompatFlags>).
const partialCompat: Schema<Partial<CompatFlags>> = object({
  authHeader: optional(union(oneOf(['bearer', 'x-api-key']), object({ custom: nonEmpty }))),
  systemRole: optional(oneOf(['system', 'developer'])), maxTokensField: optional(oneOf(['max_tokens', 'max_completion_tokens'])),
  sendToolChoice: optional(boolean()), parallelToolCalls: optional(oneOf(['true', 'false', 'omit'])),
  streamUsage: optional(boolean()), reasoningField: optional(oneOf(['reasoning_content', 'none'])),
  anthropicVersion: optional(nullable(string())), cacheBreakpoints: optional(boolean()), includeEncryptedReasoning: optional(boolean()),
  extraHeaders: optional(record(string())), extraBody: optional(record(json())), recordRaw: optional(boolean()),
});

/** Table for automatic re-testing (03 Section 6.3).*/
export type RetryPolicy =
  Record<'network' | 'network_after_output' | 'rate_limit' | 'overloaded', { max: number; delaysMs: number[] }>
  & { jitterPermille: number; maxServerWaitMs: number };
const retryRow = optional(object({ max: count, delaysMs: array(count) }));
const partialRetry: Schema<Partial<RetryPolicy>> = object({
  network: retryRow, network_after_output: retryRow, rate_limit: retryRow, overloaded: retryRow,
  jitterPermille: optional(count), maxServerWaitMs: optional(count),
});

/** Service provider configuration (Section 8.3.03).defaultAvatar It's 09.PackId; custom interfaces brand- Yes.other', defaultAvatar Yes null. */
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
  // defaultAvatar It's 09.PackId (shared.ts).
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

/** provider.configured Data: Full configuration plus configHash (03 Section 8.3) A complete snapshot is kept each time.*/
export interface ProviderConfiguredData extends ProviderConfig { configHash: string }
// Provisional: configHash"As a result of the normative summary" (03 § 8.3 )SHA-256 (a) Lowercase hexadecimal; connectionTestReport- Yeah.
export const providerConfiguredData: Schema<ProviderConfiguredData> = object({ ...providerConfigFields, configHash: sha256Hex });

/**
 * Connection test report (03 Section 10.2): provider.connection_tested The data is it.observed If the model actually returns, intercept 200 words.
 * message Only error, the service provider writes in the wrong body or frame: the original words, the saved key is replaced, and the key is intercepted to 200 words.
*/
export interface ConnectionTestReport {
  providerId: ProviderId; modelId: string; configHash: string; at: EpochMs; usage: Usage; cost: CostEstimate | null;
  results: Record<'stream' | 'tools' | 'images', {
    outcome: 'pass' | 'fail' | 'error' | 'skipped';
    callIds: ModelCallId[]; failure?: ModelFailureKind; observed?: ModelText; hint?: string; message?: string;
  }>;
}

// tentatively: 03 Section 10.2 will read observed Written string But it's "What the Model actually returns," and it's written in 01 Section 2.2.ModelText.
const testResult = object({
  outcome: oneOf(['pass', 'fail', 'error', 'skipped']), callIds: array(id('mdl')), failure: optional(modelFailureKind),
  observed: optional(modelText), hint: optional(string()), message: optional(string()),
});
export const connectionTestReport: Schema<ConnectionTestReport> = named('ConnectionTestReport', object({
  providerId, modelId: nonEmpty, configHash: sha256Hex, at: epochMs, usage, cost: nullable(costEstimate),
  results: object({ stream: testResult, tools: testResult, images: testResult }),
}));
