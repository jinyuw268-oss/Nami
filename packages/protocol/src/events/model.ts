// model, usage, provider, secret Events in four fields (01 Section 3.3; complete data in 03 Section 5.2, 15.2, secret.leak_blocked See also section 13.2.
// The data is done by field (one key field in column 01) and the verification rules are marked as the corresponding interface; the substructure is in model/Down, just quote and transfer.
// All on call model.:: Events corr For the time being.callId (01 Section 2.3); scope, actor, cause From ModelCallMeta, the connection test.scope (Section 2.1 of 03),
// So...model.* No mandatory connection. Only model.output_delta, output_stalled, output_resumed Not to be subject to landing disc (01 Section 2.5).
import { defineEvents } from '../catalog.js';
import { blobRef, modelText, type ActorRef, type BlobRef, type EpochMs, type EventDraft, type ModelText } from '../envelope.js';
import { eventType, id, type AgentId, type EventType, type ModelCallId, type TaskId } from '../ids.js';
import { array, boolean, integer, literal, named, object, oneOf, optional, record, refine, string, union, type Schema } from '../schema.js';
import { contextIncludes, epochMs, modelRef, providerId, type ContextIncludes, type ModelRef, type ProviderId } from './shared.js';
import {
  modelFailureKind, modelTimeouts, protocolId, sentParams, stopReason,
  type ModelFailureKind, type ModelTimeouts, type ParsedToolCall, type ProtocolId, type SentParams, type StopReason,
} from './model/call.js';
import { connectionTestReport, providerConfiguredData, type ConnectionTestReport, type ProviderConfiguredData } from './model/provider.js';
import { redactionOutlet, secretSlot, type RedactionOutlet, type SecretSlot } from './model/secret.js';
import { costEstimate, usage, type CostEstimate, type Micros, type Usage } from './model/usage.js';
import { optionalCallSources, type CallSource } from './model/sources.js';

export * from './model/call.js';
export * from './model/usage.js';
export * from './model/provider.js';
export * from './model/secret.js';
export * from './model/sources.js';

const count = integer({ min: 0 });
const permille = integer({ min: 0, max: 1000 });   // 0 to 1000 per 1,000 inhabitants (03 § 12, 08)
const micros = integer({ min: 0 });
const nonEmpty = string({ minLength: 1 });
const callId = id('mdl');
const purpose = oneOf(['plan', 'step', 'summary', 'test']);

// ---- model.*(03 § 5.2) *

/** model.call_started: durable We'll leave the call.input.manifest It's 04.ContextManifest, input.wire It's 03.WireManifest (03 Section 2.3 )*/
export interface ModelCallStartedData {
  callId: ModelCallId; modelRef: ModelRef; wireFormat: ProtocolId; purpose: 'plan' | 'step' | 'summary' | 'test';
  input: { manifest: BlobRef; wire: BlobRef; includes: ContextIncludes; estInputTokens: number };
  redactions: number;
  attempt: number; retryOf?: ModelCallId;
  /**Short names for this external content. No missing names, no empty arrays.*/
  sources?: CallSource[];
  params: SentParams; timeouts: ModelTimeouts; endpointHost: string;
}
export const modelCallStartedData: Schema<ModelCallStartedData> = object({
  callId, modelRef, wireFormat: protocolId, purpose,
  input: object({ manifest: blobRef, wire: blobRef, includes: contextIncludes, estInputTokens: count }),
  redactions: count, attempt: integer({ min: 1 }), retryOf: optional(callId),
  sources: optionalCallSources,
  params: sentParams, timeouts: modelTimeouts, endpointHost: nonEmpty,
});

/** model.output_started: latencyMs From sending a request to the first output data.*/
export interface ModelOutputStartedData { callId: ModelCallId; latencyMs: number }
export const modelOutputStartedData: Schema<ModelOutputStartedData> = object({ callId, latencyMs: count });

/** model.output_delta: a single paragraph for every 250 ms (01 § 8.3); offset is the number of characters received previously in the widget (in the case of the widget)UTF-16 Code.*/
export interface ModelOutputDeltaData {
  callId: ModelCallId; channel: 'text' | 'reasoning' | 'tool_args';
  part: number; offset: number;
  text: ModelText; firstAt: EpochMs; lastAt: EpochMs;
}
export const modelOutputDeltaData: Schema<ModelOutputDeltaData> = object({
  callId, channel: oneOf(['text', 'reasoning', 'tool_args']), part: count, offset: count, text: modelText, firstAt: epochMs, lastAt: epochMs,
});

/** model.output_stalled: Output midway 1.5 seconds without new data.*/
export interface ModelOutputStalledData { callId: ModelCallId; lastDataAt: EpochMs }
export const modelOutputStalledData: Schema<ModelOutputStalledData> = object({ callId, lastDataAt: epochMs });

/** model.output_resumed: data received after pause.*/
export interface ModelOutputResumedData { callId: ModelCallId }
export const modelOutputResumedData: Schema<ModelOutputResumedData> = object({ callId });

/** model.call_finished: The full text of the parameter is in response The blogger says that the government is not in a position to do so.toolCalls No, I don't.argsText, args. */
export interface ModelCallFinishedData {
  callId: ModelCallId; stopReason: StopReason; providerStopReason: string;
  usage: Usage; response: BlobRef; textLength: number;
  toolCalls: Omit<ParsedToolCall, 'argsText' | 'args'>[];
}
export const modelCallFinishedData: Schema<ModelCallFinishedData> = object({
  callId, stopReason, providerStopReason: string(), usage, response: blobRef, textLength: count,
  toolCalls: array(object({
    toolCallId: id('tcl'), providerCallId: string(), name: string(),
    status: oneOf(['ok', 'invalid_json', 'not_object', 'incomplete', 'too_large', 'unknown_tool']),
  })),
});

/** model.call_failed: message The key has been removed (Section 9.5 of 03); cancelReason Only kind=cancelled (03 § 5.1 )*/
export interface ModelCallFailedData {
  callId: ModelCallId; stage: 'prepare' | 'connect' | 'stream'; kind: ModelFailureKind;
  status?: number; message: string; retryable: boolean;
  willRetry: boolean;
  cancelReason?: 'stop' | 'urgent_instruction' | 'pause' | 'takeover';
  providerCode?: string; requestId?: string; retryAfterMs?: number;
  partial?: { textLength: number; toolCallsStarted: number };
}
export const modelCallFailedData: Schema<ModelCallFailedData> = refine(
  object({
    callId, stage: oneOf(['prepare', 'connect', 'stream']), kind: modelFailureKind,
    status: optional(count), message: string(), retryable: boolean(), willRetry: boolean(),
    cancelReason: optional(oneOf(['stop', 'urgent_instruction', 'pause', 'takeover'])),
    providerCode: optional(string()), requestId: optional(string()), retryAfterMs: optional(count),
    partial: optional(object({ textLength: count, toolCallsStarted: count })),
  }),
  'cancelReason 只在 kind=cancelled 时（03 第 5.1、5.2 节）',
  (data) => data.cancelReason === undefined || data.kind === 'cancelled',
);

/** model.retry_scheduled: with failed call_failed (a) The same set of references; retryAt It's server time.*/
export interface ModelRetryScheduledData { callId: ModelCallId; attempt: number; delayMs: number; reason: ModelFailureKind; retryAt: EpochMs }
export const modelRetryScheduledData: Schema<ModelRetryScheduledData> = object({
  callId, attempt: integer({ min: 1 }), delayMs: count, reason: modelFailureKind, retryAt: epochMs,
});

/** model.retry_abandoned: scheduled to be discontinued for re-testing that has not yet started (03 Section 15.2; 01 Section 9.1 when restarted)service_restart). */
export interface ModelRetryAbandonedData { callId: ModelCallId; reason: 'cancelled' | 'service_stopping' | 'service_restart' }
export const modelRetryAbandonedData: Schema<ModelRetryAbandonedData> = object({
  callId, reason: oneOf(['cancelled', 'service_stopping', 'service_restart']),
});

// ---- usage.*(03 § 11, 12) -

/** usage.recorded: Service provider writes when usage or output is received (03 Section 11.1).tokens Yes.Usage first five; when price is not available cost Yes null. */
export interface UsageRecordedData {
  callId: ModelCallId; agentId?: AgentId;
  tokens: Omit<Usage, 'quality' | 'anomalies' | 'cacheWriteLong'>;
  cost: CostEstimate | null;
  modelRef: ModelRef; purpose: 'plan' | 'step' | 'summary' | 'test'; quality: Usage['quality'];
  costMissing?: 'no_price' | 'usage_missing';
}
// Provisional: agentId Optional.01 Section 3.3 lists it as a key field but connects to a test scope The caller in the name of the plugin is the plugin (03 Section 2.1, 3.3), none of which is the original.Agent.
export const usageRecordedData: Schema<UsageRecordedData> = object({
  callId, agentId: optional(id('agt')),
  tokens: object({ input: count, output: count, cacheRead: count, cacheWrite: count, reasoning: count }),
  cost: union(costEstimate, literal(null)),
  modelRef, purpose, quality: oneOf(['reported', 'partial', 'missing']),
  costMissing: optional(oneOf(['no_price', 'usage_missing'])),
});

/** usage.budget_set: You set, change, cancel the budget for the root mission (03 §12).fxRates 1 Foreign currency unit equals one million parts of the budget.*/
export interface UsageBudgetSetData {
  rootTaskId: TaskId; limitMicros: Micros; currency: string;
  warnPermille: number; fxRates: Record<string, Micros>; cleared: boolean;
}
export const usageBudgetSetData: Schema<UsageBudgetSetData> = refine(
  object({
    rootTaskId: id('tsk'), limitMicros: micros, currency: nonEmpty, warnPermille: permille, fxRates: record(micros), cleared: boolean(),
  }),
  '取消（cleared）时 limitMicros 写 0（03 第 12 节）',
  (data) => !data.cleared || data.limitMicros === 0,
);

/** 03 BudgetInput (Section 12): amounts given when budget is established; contracts It's...ModelAdmin.setBudget It's the same shape.*/
export interface BudgetInput { limitMicros: Micros; currency: string; warnPermille?: number; fxRates?: Record<string, Micros> }
export const budgetInput: Schema<BudgetInput> = named('BudgetInput', object({
  limitMicros: micros, currency: nonEmpty, warnPermille: optional(permille), fxRates: optional(record(micros)),
}));

const DEFAULT_WARN_PERMILLE = 800;

/**
 * The one at work.usage.budget_set. The following draft (03 Section 12): Pure function, supplementary default (alarm line 800, exchange rate empty).
 * Coordinated programming to include it in the writing task.created The ones that you're going to be able to get your hands on.04b Section 14) and so usage.budget_set And the creators let go.orchestrator (01 Section 3.3 )
*/
export function budgetSetDraft(rootTaskId: TaskId, budget: BudgetInput, actor: ActorRef): EventDraft<'usage.budget_set'> {
  return {
    type: 'usage.budget_set', provenance: 'observed', actor, scope: {},
    data: {
      rootTaskId, limitMicros: budget.limitMicros, currency: budget.currency,
      warnPermille: budget.warnPermille ?? DEFAULT_WARN_PERMILLE, fxRates: budget.fxRates ?? {}, cleared: false,
    },
  };
}

/** Cancel the budget (%1)setBudget (rootTaskId, null♪ The one that wrote: ♪limitMicros Write 0, currency, alarm line, exchange rate follows the original one (03 § 12); not when there was no budget.*/
export function budgetClearedDraft(rootTaskId: TaskId, previous: UsageBudgetSetData, actor: ActorRef): EventDraft<'usage.budget_set'> {
  return {
    type: 'usage.budget_set', provenance: 'observed', actor, scope: {},
    data: { rootTaskId, limitMicros: 0, currency: previous.currency, warnPermille: previous.warnPermille, fxRates: previous.fxRates, cleared: true },
  };
}

/** usage.budget_reached: cumulative first-time ceiling reached.*/
export interface UsageBudgetReachedData { rootTaskId: TaskId; limitMicros: Micros; currency: string; spentMicros: Micros; lastCallId: ModelCallId }
export const usageBudgetReachedData: Schema<UsageBudgetReachedData> = object({
  rootTaskId: id('tsk'), limitMicros: micros, currency: nonEmpty, spentMicros: micros, lastCallId: callId,
});

/** usage.budget_warned: cumulative first-time compliance with the alarm line (03 Section 15.2 mandatory connection rootTaskId). */
export interface UsageBudgetWarnedData { rootTaskId: TaskId; limitMicros: Micros; currency: string; spentMicros: Micros }
export const usageBudgetWarnedData: Schema<UsageBudgetWarnedData> = object({
  rootTaskId: id('tsk'), limitMicros: micros, currency: nonEmpty, spentMicros: micros,
});

/** usage.price_table_updated: with the previous version of the price table (03 Section 11.4); table The price list is converted.entries It's a bar number.*/
export interface UsagePriceTableUpdatedData { source: string; version: string; fetchedAt: EpochMs; table: BlobRef; entries: number }
export const usagePriceTableUpdatedData: Schema<UsagePriceTableUpdatedData> = object({
  source: nonEmpty, version: nonEmpty, fetchedAt: epochMs, table: blobRef, entries: count,
});

// ---- provider.*(03 § 8.3, 8.7, 10) -

/** provider.removed: Delete the service provider configuration.*/
export interface ProviderRemovedData { providerId: ProviderId }
export const providerRemovedData: Schema<ProviderRemovedData> = object({ providerId });

/** provider.connection_tested: Data is the connection test report (03 Section 10.2).*/
export type ProviderConnectionTestedData = ConnectionTestReport;
export const providerConnectionTestedData: Schema<ProviderConnectionTestedData> = connectionTestReport;

/** provider.default_model_set: null Indication of cancellation (Section 8.7 of 03).*/
export interface ProviderDefaultModelSetData { modelRef: ModelRef | null }
export const providerDefaultModelSetData: Schema<ProviderDefaultModelSetData> = object({ modelRef: union(modelRef, literal(null)) });

// ---- secret.* (03 Section 9.3; 10 Section 4.4,13.2: never key value -

/** secret.set: Set or replace a key.fingerprint Yes.HMAC-SHA256 the first 8 hexadecimal characters to see if the change has not been made.*/
export interface SecretSetData { slot: SecretSlot; fingerprint: string; setAt: EpochMs }
// tentatively: 03 Section 9.3 only reads "Preceive 8 hexadecimal characters", and s/heaves are written in lowercase form in the summary values of Section 2.1.
const fingerprint = string({ pattern: /^[0-9a-f]{8}$/ });
export const secretSetData: Schema<SecretSetData> = object({ slot: secretSlot, fingerprint, setAt: epochMs });

/** secret.removed: Delete a key.*/
export interface SecretRemovedData { slot: SecretSlot; fingerprint: string; setAt: EpochMs }
// tentatively: 03 Section 9.3"secret.set, secret.removed Data: slot Plus fingerprint, setAt", not separately; removed And literally both.
export const secretRemovedData: Schema<SecretRemovedData> = object({ slot: secretSlot, fingerprint, setAt: epochMs });

/** secret.leak_blocked: De-sensitive exit stopped the key that was kept (10 Section 4.4).kind Yes, 10 SecretHit['kind'; same exit and key merge per minute.*/
export interface SecretLeakBlockedData {
  outlet: RedactionOutlet; kind: 'stored' | 'product_token'; slot?: SecretSlot;
  producer: string; eventType?: EventType; fieldPath?: string; count: number; firstAt: EpochMs;
}
export const secretLeakBlockedData: Schema<SecretLeakBlockedData> = object({
  outlet: redactionOutlet, kind: oneOf(['stored', 'product_token']), slot: optional(secretSlot),
  producer: nonEmpty, eventType: optional(eventType), fieldPath: optional(nonEmpty), count: integer({ min: 1 }), firstAt: epochMs,
});

export interface ModelEventData {
  'model.call_started': ModelCallStartedData;
  'model.output_started': ModelOutputStartedData;
  'model.output_delta': ModelOutputDeltaData;
  'model.output_stalled': ModelOutputStalledData;
  'model.output_resumed': ModelOutputResumedData;
  'model.call_finished': ModelCallFinishedData;
  'model.call_failed': ModelCallFailedData;
  'model.retry_scheduled': ModelRetryScheduledData;
  'model.retry_abandoned': ModelRetryAbandonedData;
  'usage.recorded': UsageRecordedData;
  'usage.budget_set': UsageBudgetSetData;
  'usage.budget_reached': UsageBudgetReachedData;
  'usage.budget_warned': UsageBudgetWarnedData;
  'usage.price_table_updated': UsagePriceTableUpdatedData;
  'provider.configured': ProviderConfiguredData;
  'provider.removed': ProviderRemovedData;
  'provider.connection_tested': ProviderConnectionTestedData;
  'provider.default_model_set': ProviderDefaultModelSetData;
  'secret.set': SecretSetData;
  'secret.removed': SecretRemovedData;
  'secret.leak_blocked': SecretLeakBlockedData;
}

// Provisional: 01,03 to be awarded only model.:: A link number (in the form of a link number)callId;the rest of the type corr All of them.optional.usage.budget_set, budget_reached The link is not written.
// (Only budget_warned It's in 03, section 15.2 rootTaskId).
const MODEL = { owner: '03', producers: ['models'], scope: [], corr: 'required' } as const;
const OTHER = { owner: '03', producers: ['models'], scope: [], corr: 'optional' } as const;
const SECRETS = { owner: '03', producers: ['secrets'], scope: [], corr: 'optional' } as const;

export const MODEL_EVENTS = defineEvents<ModelEventData>({
  'model.call_started': { ...MODEL, payload: modelCallStartedData, blobs: 'required', volatile: ['input.estInputTokens'] },
  'model.output_started': { ...MODEL, payload: modelOutputStartedData, blobs: 'none' },
  'model.output_delta': { ...MODEL, payload: modelOutputDeltaData, blobs: 'optional', durable: false },
  'model.output_stalled': { ...MODEL, payload: modelOutputStalledData, blobs: 'none', durable: false },
  'model.output_resumed': { ...MODEL, payload: modelOutputResumedData, blobs: 'none', durable: false },
  'model.call_finished': { ...MODEL, payload: modelCallFinishedData, blobs: 'required' },
  'model.call_failed': { ...MODEL, payload: modelCallFailedData, blobs: 'none' },
  'model.retry_scheduled': { ...MODEL, payload: modelRetryScheduledData, blobs: 'none' },
  'model.retry_abandoned': { ...MODEL, payload: modelRetryAbandonedData, blobs: 'none' },
  'usage.recorded': { ...OTHER, payload: usageRecordedData, blobs: 'none' },
  'usage.budget_set': { ...OTHER, producers: ['models', 'orchestrator'], payload: usageBudgetSetData, blobs: 'none' },
  'usage.budget_reached': { ...OTHER, payload: usageBudgetReachedData, blobs: 'none' },
  'usage.budget_warned': { ...OTHER, scope: ['rootTaskId'], payload: usageBudgetWarnedData, blobs: 'none' },
  'usage.price_table_updated': { ...OTHER, payload: usagePriceTableUpdatedData, blobs: 'required' },
  'provider.configured': { ...OTHER, payload: providerConfiguredData, blobs: 'none' },
  'provider.removed': { ...OTHER, payload: providerRemovedData, blobs: 'none' },
  'provider.connection_tested': { ...OTHER, payload: providerConnectionTestedData, blobs: 'optional' },
  'provider.default_model_set': { ...OTHER, payload: providerDefaultModelSetData, blobs: 'none' },
  'secret.set': { ...SECRETS, payload: secretSetData, blobs: 'none' },
  'secret.removed': { ...SECRETS, payload: secretRemovedData, blobs: 'none' },
  'secret.leak_blocked': { ...SECRETS, producers: ['journal', 'runtime', 'gateway', 'exec'], payload: secretLeakBlockedData, blobs: 'none' },
});
