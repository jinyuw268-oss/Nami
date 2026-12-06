// model、usage、provider、secret 四个领域的事件（01 第 3.3 节；完整数据归 03 第 5.2、15.2 节，secret.leak_blocked 另见 10 第 13.2 节）。
// 数据照 03 逐字段写（01 列的关键字段一个不少），校验规则标注成对应的接口；子结构在 model/ 下，只由这里引用并转出。
// 每次调用的全部 model.* 事件 corr 为该次的 callId（01 第 2.3 节）；scope、actor、cause 取自 ModelCallMeta，连接测试的 scope 为空（03 第 2.1 节），
// 所以 model.* 不设必填关联。只有 model.output_delta、output_stalled、output_resumed 不等落盘（01 第 2.5 节）。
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
const permille = integer({ min: 0, max: 1000 });   // 千分比，0 至 1000（03 第 12 节，08）
const micros = integer({ min: 0 });
const nonEmpty = string({ minLength: 1 });
const callId = id('mdl');
const purpose = oneOf(['plan', 'step', 'summary', 'test']);

// ---- model.*（03 第 5.2 节） ----

/** model.call_started：durable，落盘后才发请求。input.manifest 是 04 的 ContextManifest，input.wire 是 03 的 WireManifest（03 第 2.3 节）。 */
export interface ModelCallStartedData {
  callId: ModelCallId; modelRef: ModelRef; wireFormat: ProtocolId; purpose: 'plan' | 'step' | 'summary' | 'test';
  input: { manifest: BlobRef; wire: BlobRef; includes: ContextIncludes; estInputTokens: number };
  redactions: number;
  attempt: number; retryOf?: ModelCallId;
  /**本次外来内容的短名。没有就省略，不写空数组。 */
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

/** model.output_started：latencyMs 从发出请求到第一份输出数据。 */
export interface ModelOutputStartedData { callId: ModelCallId; latencyMs: number }
export const modelOutputStartedData: Schema<ModelOutputStartedData> = object({ callId, latencyMs: count });

/** model.output_delta：每 250 毫秒合并一段（01 第 8.3 节）；offset 是该部件里此前已收到的字符数（UTF-16 码元）。 */
export interface ModelOutputDeltaData {
  callId: ModelCallId; channel: 'text' | 'reasoning' | 'tool_args';
  part: number; offset: number;
  text: ModelText; firstAt: EpochMs; lastAt: EpochMs;
}
export const modelOutputDeltaData: Schema<ModelOutputDeltaData> = object({
  callId, channel: oneOf(['text', 'reasoning', 'tool_args']), part: count, offset: count, text: modelText, firstAt: epochMs, lastAt: epochMs,
});

/** model.output_stalled：输出中途 1.5 秒没有新数据。 */
export interface ModelOutputStalledData { callId: ModelCallId; lastDataAt: EpochMs }
export const modelOutputStalledData: Schema<ModelOutputStalledData> = object({ callId, lastDataAt: epochMs });

/** model.output_resumed：停顿后又收到数据。 */
export interface ModelOutputResumedData { callId: ModelCallId }
export const modelOutputResumedData: Schema<ModelOutputResumedData> = object({ callId });

/** model.call_finished：参数全文在 response（完整回复的大块内容）里，toolCalls 不带 argsText、args。 */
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

/** model.call_failed：message 已去掉密钥（03 第 9.5 节）；cancelReason 只在 kind=cancelled 时（03 第 5.1 节）。 */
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

/** model.retry_scheduled：与失败的 call_failed 同一批写入；retryAt 是到时的服务器时间。 */
export interface ModelRetryScheduledData { callId: ModelCallId; attempt: number; delayMs: number; reason: ModelFailureKind; retryAt: EpochMs }
export const modelRetryScheduledData: Schema<ModelRetryScheduledData> = object({
  callId, attempt: integer({ min: 1 }), delayMs: count, reason: modelFailureKind, retryAt: epochMs,
});

/** model.retry_abandoned：已排定、还没开始的重试不再进行（03 第 15.2 节；01 第 9.1 节重启时补 service_restart）。 */
export interface ModelRetryAbandonedData { callId: ModelCallId; reason: 'cancelled' | 'service_stopping' | 'service_restart' }
export const modelRetryAbandonedData: Schema<ModelRetryAbandonedData> = object({
  callId, reason: oneOf(['cancelled', 'service_stopping', 'service_restart']),
});

// ---- usage.*（03 第 11、12 节） ----

/** usage.recorded：服务商报了用量或已收到输出时才写（03 第 11.1 节）。tokens 是 Usage 的前五项；没有价格时 cost 为 null。 */
export interface UsageRecordedData {
  callId: ModelCallId; agentId?: AgentId;
  tokens: Omit<Usage, 'quality' | 'anomalies' | 'cacheWriteLong'>;
  cost: CostEstimate | null;
  modelRef: ModelRef; purpose: 'plan' | 'step' | 'summary' | 'test'; quality: Usage['quality'];
  costMissing?: 'no_price' | 'usage_missing';
}
// 暂定：agentId 可选。01 第 3.3 节把它列为关键字段，但连接测试的 scope 为空、发起者是你，以插件名义的调用发起者是插件（03 第 2.1、3.3 节），都没有 Agent。
export const usageRecordedData: Schema<UsageRecordedData> = object({
  callId, agentId: optional(id('agt')),
  tokens: object({ input: count, output: count, cacheRead: count, cacheWrite: count, reasoning: count }),
  cost: union(costEstimate, literal(null)),
  modelRef, purpose, quality: oneOf(['reported', 'partial', 'missing']),
  costMissing: optional(oneOf(['no_price', 'usage_missing'])),
});

/** usage.budget_set：你设、改、取消根任务的预算（03 第 12 节）。fxRates：1 个外币单位折合多少预算币种的百万分之一。 */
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

/** 03 的 BudgetInput（第 12 节）：设预算时给的数；contracts 的 ModelAdmin.setBudget 收的是同一个形状。 */
export interface BudgetInput { limitMicros: Micros; currency: string; warnPermille?: number; fxRates?: Record<string, Micros> }
export const budgetInput: Schema<BudgetInput> = named('BudgetInput', object({
  limitMicros: micros, currency: nonEmpty, warnPermille: optional(permille), fxRates: optional(record(micros)),
}));

const DEFAULT_WARN_PERMILLE = 800;

/**
 * 开工时那条 usage.budget_set 的草稿（03 第 12 节）：纯函数，补默认值（提醒线 800、汇率空）。
 * 协作编排把它放进写 task.created 的那一批（04b 第 14 节），所以 usage.budget_set 的产生者也放行 orchestrator（01 第 3.3 节）。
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

/** 取消预算（setBudget(rootTaskId, null)）写的那条：limitMicros 写 0，币种、提醒线、汇率沿用原来那份（03 第 12 节）；原来没有预算时不写。 */
export function budgetClearedDraft(rootTaskId: TaskId, previous: UsageBudgetSetData, actor: ActorRef): EventDraft<'usage.budget_set'> {
  return {
    type: 'usage.budget_set', provenance: 'observed', actor, scope: {},
    data: { rootTaskId, limitMicros: 0, currency: previous.currency, warnPermille: previous.warnPermille, fxRates: previous.fxRates, cleared: true },
  };
}

/** usage.budget_reached：累计第一次达到上限。 */
export interface UsageBudgetReachedData { rootTaskId: TaskId; limitMicros: Micros; currency: string; spentMicros: Micros; lastCallId: ModelCallId }
export const usageBudgetReachedData: Schema<UsageBudgetReachedData> = object({
  rootTaskId: id('tsk'), limitMicros: micros, currency: nonEmpty, spentMicros: micros, lastCallId: callId,
});

/** usage.budget_warned：累计第一次达到提醒线（03 第 15.2 节，必填关联 rootTaskId）。 */
export interface UsageBudgetWarnedData { rootTaskId: TaskId; limitMicros: Micros; currency: string; spentMicros: Micros }
export const usageBudgetWarnedData: Schema<UsageBudgetWarnedData> = object({
  rootTaskId: id('tsk'), limitMicros: micros, currency: nonEmpty, spentMicros: micros,
});

/** usage.price_table_updated：用上一个新的价格表版本（03 第 11.4 节）；table 是转换后的价格表，entries 是条数。 */
export interface UsagePriceTableUpdatedData { source: string; version: string; fetchedAt: EpochMs; table: BlobRef; entries: number }
export const usagePriceTableUpdatedData: Schema<UsagePriceTableUpdatedData> = object({
  source: nonEmpty, version: nonEmpty, fetchedAt: epochMs, table: blobRef, entries: count,
});

// ---- provider.*（03 第 8.3、8.7、10 节） ----

/** provider.removed：删除服务商配置。 */
export interface ProviderRemovedData { providerId: ProviderId }
export const providerRemovedData: Schema<ProviderRemovedData> = object({ providerId });

/** provider.connection_tested：数据就是连接测试报告（03 第 10.2 节）。 */
export type ProviderConnectionTestedData = ConnectionTestReport;
export const providerConnectionTestedData: Schema<ProviderConnectionTestedData> = connectionTestReport;

/** provider.default_model_set：null 表示取消（03 第 8.7 节）。 */
export interface ProviderDefaultModelSetData { modelRef: ModelRef | null }
export const providerDefaultModelSetData: Schema<ProviderDefaultModelSetData> = object({ modelRef: union(modelRef, literal(null)) });

// ---- secret.*（03 第 9.3 节；10 第 4.4、13.2 节）：永远不含密钥值 ----

/** secret.set：设置或更换一个密钥。fingerprint 是 HMAC-SHA256 的前 8 个十六进制字符，只用来看出换没换过。 */
export interface SecretSetData { slot: SecretSlot; fingerprint: string; setAt: EpochMs }
// 暂定：03 第 9.3 节只写“前 8 个十六进制字符”，大小写照 01 第 2.1 节摘要值的写法取小写。
const fingerprint = string({ pattern: /^[0-9a-f]{8}$/ });
export const secretSetData: Schema<SecretSetData> = object({ slot: secretSlot, fingerprint, setAt: epochMs });

/** secret.removed：删除一个密钥。 */
export interface SecretRemovedData { slot: SecretSlot; fingerprint: string; setAt: EpochMs }
// 暂定：03 第 9.3 节写“secret.set、secret.removed 的数据：slot，加 fingerprint、setAt”，没分开说；removed 照字面也带这两项（指被删的那个值）。
export const secretRemovedData: Schema<SecretRemovedData> = object({ slot: secretSlot, fingerprint, setAt: epochMs });

/** secret.leak_blocked：脱敏出口拦下了已保存的密钥（10 第 4.4 节）。kind 是 10 的 SecretHit['kind']；同一出口和密钥位每分钟合并。 */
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

// 暂定：01、03 只给 model.* 写了关联号（callId）；其余类型 corr 一律 optional。usage.budget_set、budget_reached 的必填关联没写，先不设
// （只有 budget_warned 在 03 第 15.2 节写了 rootTaskId）。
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
