// 写法适配器（扩展点 model_provider，03 第 3.2 节）与生效的能力（03 第 7.2 节）。
// 默认实现三个纯函数：不联网、不碰密钥、不读时钟；鉴权头由模型接入本体加（03 第 9.4 节）。
import type { CompatFlags, JsonValue, ModelCapabilities, ModelFailureKind, ProtocolId, ProviderId, StopReason, Usage } from '@product/protocol';
import type { Clock } from '../plugin/index.js';
import type { DiscoveredModel } from './gateway.js';
import type { ModelRequest } from './request.js';

/** 一种写法。 */
export interface ModelProvider {
  readonly wireFormat: ProtocolId;
  readonly displayName: string;
  /** 03 第 4.1 节。images 由模型接入本体先从大块内容取出；请求里的图在 images 里找不到就返回 invalid_request。 */
  buildRequest?(req: ModelRequest, target: ResolvedTarget, images: ResolvedImages): WireRequest | { error: { kind: ModelFailureKind; message: string } };
  /** 03 第 4.3 至 4.5 节，每次调用新建一个。 */
  createParser?(): StreamParser;
  /** 03 第 6.1 节。 */
  classifyError?(status: number, headers: HeaderMap, body: string): ProviderErrorInfo;
  /** 03 第 7.3 节。 */
  discovery?: { listRequest(t: ResolvedTarget): WireRequest; parseList(body: string): DiscoveredModel[] };
  /** 自带传输的实现只实现这一个：脚本化假模型（03 第 14 节），以后的非 HTTP 写法。 */
  stream?(req: ModelRequest, target: ResolvedTarget, ctx: { signal: AbortSignal; clock: Clock }): AsyncIterable<ProviderStreamEvent>;
}

/** 生效的能力：四层合成后的结果；sources 的键为字段路径（03 第 7.2 节）。 */
export type EffectiveCapabilities = ModelCapabilities & { sources: Record<string, 'user' | 'tested' | 'discovered' | 'catalog' | 'unknown'> };

/** 一张取出的图：base64 不带 `data:` 前缀。 */
export interface ResolvedImage { mime: string; base64: string }
/** 键是 BlobRef.hash；请求不带图时是空对象。 */
export type ResolvedImages = Record<string, ResolvedImage>;

export interface ResolvedTarget { providerId: ProviderId; modelId: string; baseUrl: string; compat: CompatFlags; caps: EffectiveCapabilities }
/** 不含鉴权头。 */
export interface WireRequest { method: 'POST' | 'GET'; path: string; headers: HeaderMap; body?: string }
export type HeaderMap = Record<string, string>;
export type SseEvent = { event?: string; data: string } | { comment: string };
/** end：连接正常关闭时调用。 */
export interface StreamParser { feed(ev: SseEvent): ProviderStreamEvent[]; end(): ProviderStreamEvent[] }

/** part 是部件在这条助手消息里的序号，模型接入按它把片段归到同一个部件。 */
export type ProviderStreamEvent =
  | { t: 'meta'; providerResponseId?: string }
  /** ping、保活；自带传输的实现用它表示连接还活着。 */
  | { t: 'keepalive' }
  | { t: 'text'; part: number; text: string; refusal?: boolean }
  | { t: 'reasoning'; part: number; text: string; form: 'full' | 'summary' }
  | { t: 'reasoning_done'; part: number; replay?: JsonValue; redacted?: boolean }
  | { t: 'tool_start'; part: number; providerCallId?: string; name: string }
  | { t: 'tool_args'; part: number; text: string }
  /** 有的写法结束时再给一次全文。 */
  | { t: 'tool_done'; part: number; fullArgs?: string }
  /** 已按 03 第 11.2 节换算、按字段合并后的当前值；取最后一份。 */
  | { t: 'usage'; usage: Usage }
  | { t: 'finish'; stopReason: StopReason; raw: string }
  /** 200 之后在流里来的错误。 */
  | { t: 'error'; info: ProviderErrorInfo };

export interface ProviderErrorInfo { kind: ModelFailureKind; status?: number; providerCode?: string; message: string; retryAfterMs?: number; requestId?: string }
