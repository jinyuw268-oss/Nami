// 模型接入（位置 models，03 第 3.1 节）的两面：运行时用的 ModelGateway、设置用的 ModelAdmin；预算的输入（03 第 12 节）。
// 担任这个位置的插件（含替身）必须同时提供这两面，并负责写 model.*、usage.*、provider.* 事件。
import type { ActorRef, BudgetInput, ConnectionTestReport, ModelCapabilities, ModelRef, PriceEntry, ProviderConfig, ProviderId, SecretSlot, TaskId } from '@product/protocol';
import type { WireFormat } from './catalog.js';
import type { AppendOptions } from '../journal/index.js';
import type { EffectiveCapabilities } from './provider.js';
import type { ModelCallOutcome, ModelFailure } from './response.js';
import type { ModelRequest } from './request.js';

/** 运行时用的一面。由 plugins/models 担任“模型接入”位置（00 第 4.2 节）。 */
export interface ModelGateway {
  /** 按 03 第 6.3 节自动重试；不抛错；guard 见 03 第 5.3 节第 1 条。 */
  call(req: ModelRequest, opts: { signal: AbortSignal; guard?: AppendOptions<unknown>['guard'] }): Promise<ModelCallOutcome>;
  /** 生效的能力（03 第 7.2 节）；不认识的模型返回 null。 */
  capabilities(ref: ModelRef): EffectiveCapabilities | null;
  /** 保守估计（03 第 7.5 节）。 */
  estimateInputTokens(req: Pick<ModelRequest, 'model' | 'system' | 'messages' | 'tools'>): number;
  /** 已配置的模型及是否可用。 */
  models(): ModelSummary[];
}

export interface ModelSummary {
  ref: ModelRef; displayName: string; providerName: string; brand: string; kind: 'cloud' | 'local' | 'other';
  /** wire_missing：配置的写法没有装对应的 model_provider。not_configured：models() 不会给，留给拿着 ModelRef 却在列表里找不到的调用方（如默认模型）填。 */
  ready: boolean; problems: ('no_context_window' | 'no_credentials' | 'disabled' | 'key_store_locked' | 'wire_missing' | 'not_configured')[];
  /** 能不能看图：true 能、false 不能、null 不知道；取 capabilities(ref).input.images 合成后的值（03 第 7.2 节），给界面提示用。 */
  images: boolean | null;
}
/** 03 第 7.3 节。 */
export interface DiscoveredModel { modelId: string; displayName?: string; caps: Partial<ModelCapabilities> }
export interface ConfigError { field: string; code: 'capacity_required' | 'invalid_id' | 'duplicate_id' | 'invalid_url' | 'invalid_compat'; message: string }

/** 返回 void 的设置方法拒绝时抛它（03 第 8.7 节，如 setDefaultModel）；本机接口按 name 认出、回 422（参数内容不合格），不用引用 plugins/models。 */
export interface ConfigRejected extends Error {
  readonly name: 'ConfigRejected';
  readonly errors: ConfigError[];
}

/** 设置的一面。只由本机接口在桌面会话下调用（08）；Agent 和手机调不到。改动类方法只接受 actor.kind === 'user' 且不带 deviceId。 */
export interface ModelAdmin {
  saveProvider(cfg: ProviderConfig, actor: ActorRef): Promise<{ ok: true; configHash: string } | { ok: false; errors: ConfigError[] }>;
  removeProvider(providerId: ProviderId, actor: ActorRef): Promise<void>;
  /** 03 第 7.3 节，不写配置。 */
  discoverModels(providerId: ProviderId): Promise<DiscoveredModel[] | { error: ModelFailure }>;
  /** 03 第 8.5 节，只连本机回环地址。 */
  detectLocal(): Promise<{ catalogId: ProviderId; baseUrl: string; models: string[] }[]>;
  /**
 * 03 第 10 节。不带 signal 的跑完三项才返回。带 signal 的可以取消（本机接口挂在停服务的信号上）：报告写进记录之前
 * signal 中止了，就不再发下一项、不写 provider.connection_tested，返回 { cancelled: true }；正在进行的那次调用照常以 cancelled 记失败。
*/
  testConnection(ref: ModelRef, actor: ActorRef): Promise<ConnectionTestReport>;
  testConnection(ref: ModelRef, actor: ActorRef, opts: { signal: AbortSignal }): Promise<ConnectionTestReport | ConnectionTestCancelled>;
  /** 03 第 11.4 节。 */
  setManualPrices(entries: PriceEntry[], actor: ActorRef): Promise<void>;
  /** 03 第 11.4 节。 */
  updatePrices(sourceId: string, actor: ActorRef): Promise<{ version: string; entries: number } | { error: string }>;
  /** 03 第 12 节。 */
  setBudget(rootTaskId: TaskId, budget: BudgetInput | null, actor: ActorRef): Promise<void>;
  /** 03 第 8.7 节。 */
  setDefaultModel(ref: ModelRef | null, actor: ActorRef): Promise<void>;
  /** 内置目录里的服务商和现成的配置模板（路由 catalog.providers）；不联网，不含密钥。 */
  catalogProviders(): Promise<CatalogProviderOffer[]>;
}

/** 被取消的连接测试：没有报告，记录里也没有 provider.connection_tested。 */
export interface ConnectionTestCancelled { readonly cancelled: true }

/** 一家预置服务商：template 原样交给 saveProvider；密钥另经 secret.set 写进 secretSlot（auth 为 none 时是 null）。 */
export interface CatalogProviderOffer {
  providerId: ProviderId; displayName: string; kind: 'cloud' | 'local' | 'other'; brand: string;
  auth: 'api_key' | 'none' | 'optional_key'; keyHelpUrl: string; secretSlot: SecretSlot | null;
  /** 目录里有的写法；template 用的是目录标了 recommended 的那个。 */
  wireFormats: WireFormat[];
  /** 已经有这个 providerId 的配置。 */
  configured: boolean;
  template: ProviderConfig;
  /** images：目录写的能不能看图，没写是 null。 */
  models: { modelId: string; displayName: string; images: boolean | null }[];
}
