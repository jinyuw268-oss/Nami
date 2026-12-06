// Model access (03): internal message formats, two-face interfaces, writing adapters, capabilities, catalogues and price sources.
// Type embedded in event data (in ModelCapabilities, Usage, ProviderConfig Wait protocol It doesn't turn out here.
export type {
  ContentPart, ImagePart, JsonSchemaObject, ModelCallMeta, ModelMessage, ModelRequest, ModelToolDef, ReasoningReplay,
  SegmentLabel, TextPart,
} from './request.js';
export type { ModelCallOutcome, ModelFailure, ModelResponse, SegmentRef, WireManifest } from './response.js';
export type {
  EffectiveCapabilities, HeaderMap, ModelProvider, ProviderErrorInfo, ProviderStreamEvent, ResolvedImage, ResolvedImages, ResolvedTarget, SseEvent,
  StreamParser, WireRequest,
} from './provider.js';
export type {
  CatalogProviderOffer, ConfigError, ConfigRejected, ConnectionTestCancelled, DiscoveredModel, ModelAdmin, ModelGateway, ModelSummary,
} from './gateway.js';
export type { CatalogProvider, PriceSource, PriceTableFile, ProviderCatalog, WireFormat } from './catalog.js';
