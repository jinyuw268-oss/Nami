// Servicer Directory File packages/plugins/models/catalog/providers.json Format (Section 8.1) and extension point of price sources price_source (03 I'm sorry 11.4 Section).
import type { CompatFlags, EpochMs, ModelCapabilities, ModelTimeouts, PackId, PriceEntry, ProviderId } from '@product/protocol';

/** (b) Protocol writing (00 Section 6.3): only three interfaces are used in the catalogue; protocol It's...ProtocolId It's a plus.ext.*, test.scripted. */
export type WireFormat = 'openai_chat' | 'openai_responses' | 'anthropic_messages';

export interface ProviderCatalog { catalogVersion: string; checkedAt: string; providers: CatalogProvider[] }
export interface CatalogProvider {
  /** other: Neither the factory cloud nor the service, such as the self-built relay gateway.*/
  id: ProviderId; displayName: string; kind: 'cloud' | 'local' | 'other';
  /** Brand identification (workspace plates, label).*/
  brand: string;
  /** Default image package (09); generic image package with no unique image.*/
  defaultAvatar: PackId;
  /** To where to get the key (07 guide step 3); auth Yes none entry is empty.*/
  keyHelpUrl: string;
  endpoints: { wireFormat: WireFormat; baseUrl: string; recommended?: true; compat?: Partial<CompatFlags> }[];
  /** Local service is none or optional_key, does not require a key.*/
  auth: 'api_key' | 'none' | 'optional_key';
  /** discovery: Is there a model list interface?*/
  discovery: boolean; timeouts?: Partial<ModelTimeouts>;
  models: { modelId: string; displayName: string; aliases?: string[]; caps: Partial<ModelCapabilities>; timeouts?: Partial<ModelTimeouts> }[];
  errorRules?: { kind: 'context_overflow' | 'refused' | 'quota'; status?: number; code?: string; messageIncludes?: string }[];
  /** Service provider identification in price catalogues (03 Section 11.4).*/
  priceKeys?: { models_dev?: string; litellm?: string };
  /** Reference price copied from official pricing pages, used only for prefilling of hand-filled forms (03 Section 11.4).*/
  priceHints?: PriceEntry[];
  /** notes: A note for you, for example Ollama The context.*/
  docs: { api?: string; pricing?: string; models?: string }; notes: string[];
  /** Each entry must have its place of origin; basis: docs It's from official files.tested It's been measured.(03 I'm sorry 8.1 Section). */
  verified: { at: string; refs: string[]; basis: 'docs' | 'tested' } | 'unverified';
}

/** Price source extension point (Section 4.2).models.dev (default), LiteLLM Price files, hand-filled.*/
export interface PriceSource {
  id: string; displayName: string;
  license: { name: string; url: string; note?: string };
  /** Scattered with product; walk so that it can be performed by a third party process (03 Section 3.3).*/
  bundled(): Promise<PriceTableFile | null>;
  /** Only call when you order the "update price".*/
  fetchLatest?(signal: AbortSignal): Promise<PriceTableFile>;
}
export interface PriceTableFile { sourceId: string; version: string; fetchedAt: EpochMs; entries: PriceEntry[] }
