// 服务商目录文件 packages/plugins/models/catalog/providers.json 的格式（03 第 8.1 节）与价格来源扩展点 price_source（03 第 11.4 节）。
import type { CompatFlags, EpochMs, ModelCapabilities, ModelTimeouts, PackId, PriceEntry, ProviderId } from '@product/protocol';

/** 协议写法（00 第 6.3 节）：目录里的接口只用这三种；protocol 的 ProtocolId 是它加 ext.*、test.scripted。 */
export type WireFormat = 'openai_chat' | 'openai_responses' | 'anthropic_messages';

export interface ProviderCatalog { catalogVersion: string; checkedAt: string; providers: CatalogProvider[] }
export interface CatalogProvider {
  /** other：既不是厂商云端也不是本机服务，例如自建的转发网关。 */
  id: ProviderId; displayName: string; kind: 'cloud' | 'local' | 'other';
  /** 品牌标识（工位牌、标签用）。 */
  brand: string;
  /** 默认形象包（09）；没有专属形象的填 09 的通用形象包。 */
  defaultAvatar: PackId;
  /** 到哪里取密钥（07 引导第 3 步）；auth 为 none 的条目为空串。 */
  keyHelpUrl: string;
  endpoints: { wireFormat: WireFormat; baseUrl: string; recommended?: true; compat?: Partial<CompatFlags> }[];
  /** 本地服务为 none 或 optional_key，不要求填密钥。 */
  auth: 'api_key' | 'none' | 'optional_key';
  /** discovery：有没有模型列表接口。 */
  discovery: boolean; timeouts?: Partial<ModelTimeouts>;
  models: { modelId: string; displayName: string; aliases?: string[]; caps: Partial<ModelCapabilities>; timeouts?: Partial<ModelTimeouts> }[];
  errorRules?: { kind: 'context_overflow' | 'refused' | 'quota'; status?: number; code?: string; messageIncludes?: string }[];
  /** 在价格目录里的服务商标识（03 第 11.4 节）。 */
  priceKeys?: { models_dev?: string; litellm?: string };
  /** 抄自官方定价页的参考价，只用来预填手填表单（03 第 11.4 节）。 */
  priceHints?: PriceEntry[];
  /** notes：给你看的说明，例如 Ollama 的上下文。 */
  docs: { api?: string; pricing?: string; models?: string }; notes: string[];
  /** 每个条目都要有出处；basis：docs 是查官方文档得来的，tested 是实测过（03 第 8.1 节）。 */
  verified: { at: string; refs: string[]; basis: 'docs' | 'tested' } | 'unverified';
}

/** 价格来源扩展点（00 第 4.2 节）。内置三个：models.dev（默认）、LiteLLM 价格文件、手填。 */
export interface PriceSource {
  id: string; displayName: string;
  license: { name: string; url: string; note?: string };
  /** 随产品附带的快照；异步是为了能由第三方进程担任（03 第 3.3 节）。 */
  bundled(): Promise<PriceTableFile | null>;
  /** 只在你点“更新价格”时调用。 */
  fetchLatest?(signal: AbortSignal): Promise<PriceTableFile>;
}
export interface PriceTableFile { sourceId: string; version: string; fetchedAt: EpochMs; entries: PriceEntry[] }
