// Model access (location)models 03 Section 3.1 on both sides: for running time ModelGateway, set for ModelAdmin; budget input (03 § 12).
// The plugin (including a double) that serves this position must provide both sides and be responsible for writing model.*, usage.*, provider.:: Events
import type { ActorRef, BudgetInput, ConnectionTestReport, ModelCapabilities, ModelRef, PriceEntry, ProviderConfig, ProviderId, SecretSlot, TaskId } from '@product/protocol';
import type { WireFormat } from './catalog.js';
import type { AppendOptions } from '../journal/index.js';
import type { EffectiveCapabilities } from './provider.js';
import type { ModelCallOutcome, ModelFailure } from './response.js';
import type { ModelRequest } from './request.js';

/** Run the side of the clock.plugins/models As Model Access.*/
export interface ModelGateway {
  /** Press 03 Section 6.3 to retry automatically; no error is thrown; guard See Article 5.3, section 1.*/
  call(req: ModelRequest, opts: { signal: AbortSignal; guard?: AppendOptions<unknown>['guard'] }): Promise<ModelCallOutcome>;
  /** Capacity to take effect (03 Section 7.2); return of unknown model null. */
  capabilities(ref: ModelRef): EffectiveCapabilities | null;
  /** Conservative estimate (Section 7.5). 5*/
  estimateInputTokens(req: Pick<ModelRequest, 'model' | 'system' | 'messages' | 'tools'>): number;
  /** The configured model and its availability.*/
  models(): ModelSummary[];
}

export interface ModelSummary {
  ref: ModelRef; displayName: string; providerName: string; brand: string; kind: 'cloud' | 'local' | 'other';
  /** wire_missing: The configuration is not matched model_provider.not_configured: models No, leave it.ModelRef The caller that cannot be found in the list (e.g. default model) fills out.*/
  ready: boolean; problems: ('no_context_window' | 'no_credentials' | 'disabled' | 'key_store_locked' | 'wire_missing' | 'not_configured')[];
  /** Can you see the map: true Yes, false No, I can't.null Not known; taken capabilities (ref).input.images Composite value (03 Section 7.2) for interface tips.*/
  images: boolean | null;
}
/** Section 7.3.*/
export interface DiscoveredModel { modelId: string; displayName?: string; caps: Partial<ModelCapabilities> }
export interface ConfigError { field: string; code: 'capacity_required' | 'invalid_id' | 'duplicate_id' | 'invalid_url' | 'invalid_compat'; message: string }

/** Back void..and set to discard it when it is rejected (03 Section 8.7 if setDefaultModel); the interface presses name Recognized, return 422 (parameters not satisfactory), not quoted plugins/models. */
export interface ConfigRejected extends Error {
  readonly name: 'ConfigRejected';
  readonly errors: ConfigError[];
}

/** The set side. Only the in-house interface is called under the desktop session (08); Agent And the cell phone is not on. Change is accepted.actor.kind === 'user'And not with 'deviceId. */
export interface ModelAdmin {
  saveProvider(cfg: ProviderConfig, actor: ActorRef): Promise<{ ok: true; configHash: string } | { ok: false; errors: ConfigError[] }>;
  removeProvider(providerId: ProviderId, actor: ActorRef): Promise<void>;
  /** 03 Section 7.3, no configuration.*/
  discoverModels(providerId: ProviderId): Promise<DiscoveredModel[] | { error: ModelFailure }>;
  /** 03 Section 8.5, only the address of the aircraft.*/
  detectLocal(): Promise<{ catalogId: ProviderId; baseUrl: string; models: string[] }[]>;
  /**
 * 03 Section 10. Not available signal Three runs to get back.signal Could be cancelled (this interface is on the stop service signal): Report before it is recorded
 * signal If it's aborted, then no more one. No more.provider.connection_tested, return {cancelled: true;the call is on the way cancelled Failure to remember.
*/
  testConnection(ref: ModelRef, actor: ActorRef): Promise<ConnectionTestReport>;
  testConnection(ref: ModelRef, actor: ActorRef, opts: { signal: AbortSignal }): Promise<ConnectionTestReport | ConnectionTestCancelled>;
  /** 03 Section 11.4.*/
  setManualPrices(entries: PriceEntry[], actor: ActorRef): Promise<void>;
  /** 03 Section 11.4.*/
  updatePrices(sourceId: string, actor: ActorRef): Promise<{ version: string; entries: number } | { error: string }>;
  /** 03 Section 12*/
  setBudget(rootTaskId: TaskId, budget: BudgetInput | null, actor: ActorRef): Promise<void>;
  /** 03 Section 8.7.*/
  setDefaultModel(ref: ModelRef | null, actor: ActorRef): Promise<void>;
  /** Server and ready-to-use configuration template in the built-in directory (routing)catalog.providers); unconnected, unkeyd.*/
  catalogProviders(): Promise<CatalogProviderOffer[]>;
}

/** Canceled connection test: No report, no record.provider.connection_tested. */
export interface ConnectionTestCancelled { readonly cancelled: true }

/** One pre-positioned service provider: template I'll give it to you as it is.saveProvider;keys are different secret.set Write secretSlot (auth Yes none- It's time.null). */
export interface CatalogProviderOffer {
  providerId: ProviderId; displayName: string; kind: 'cloud' | 'local' | 'other'; brand: string;
  auth: 'api_key' | 'none' | 'optional_key'; keyHelpUrl: string; secretSlot: SecretSlot | null;
  /** The writing in the catalogue; template It's a catalogue.recommended The one.*/
  wireFormats: WireFormat[];
  /** There's already this.providerId- The configuration.*/
  configured: boolean;
  template: ProviderConfig;
  /** images: The catalogue says it's not a map.null. */
  models: { modelId: string; displayName: string; images: boolean | null }[];
}
