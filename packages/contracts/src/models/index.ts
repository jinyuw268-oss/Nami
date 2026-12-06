// 模型接入（03）：内部消息格式、两面接口、写法适配器、能力、目录与价格来源。
// 嵌在事件数据里的类型（ModelCapabilities、Usage、ProviderConfig 等）在 protocol，这里不转出。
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
