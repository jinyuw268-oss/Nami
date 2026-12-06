// 模型接入的内部消息格式：请求与部件（03 第 2.1 节）。由 04 组好交给 ModelGateway.call。
import type { ActorRef, BlobRef, CallSource, ContextIncludes, JsonValue, ModelRef, ProtocolId, ProviderId, ReasoningEffort, Scope, Seq, ToolCallId } from '@product/protocol';

/** 一次调用的请求，由 04 组好交给模型接入。 */
export interface ModelRequest {
  model: ModelRef;
  /** 系统提示，适配器按写法放置（03 第 4.1 节）。 */
  system?: string;
  /** 按时间顺序。 */
  messages: ModelMessage[];
  tools?: ModelToolDef[];
  toolChoice?: 'auto' | 'none' | 'required' | { name: string };
  /** 不填用能力声明推出的默认值（03 第 7.2 节）。 */
  maxOutputTokens?: number;
  /** 不填用模型默认。 */
  reasoning?: { effort: ReasoningEffort } | { off: true };
  /** 模型不支持时不发送，记进 params.dropped（03 第 5.2 节）。 */
  temperature?: number;
  stop?: string[];
  meta: ModelCallMeta;
}

export interface ModelMessage {
  /** tool 消息只含 tool_result 部件。 */
  role: 'user' | 'assistant' | 'tool';
  content: ContentPart[];
  /** 这条消息从哪来，写进 WireManifest（03 第 2.3 节）。 */
  label?: SegmentLabel;
}

export type TextPart = { type: 'text'; text: string };
/** 只收大块内容里的 PNG、JPEG；首版不收网址形式的图片。 */
export type ImagePart = { type: 'image'; image: BlobRef; detail?: 'auto' | 'low' | 'high' };
export type ContentPart =
  | TextPart
  | ImagePart
  | { type: 'tool_call'; toolCallId: ToolCallId; providerCallId: string; name: string; args: JsonValue }
  | { type: 'tool_result'; toolCallId: ToolCallId; providerCallId: string; content: (TextPart | ImagePart)[]; isError: boolean }
  | { type: 'reasoning'; text?: string; summary?: string; replay?: ReasoningReplay; redacted?: boolean };

/** 推理内容的回传块：只能原样发回给产生它的那个模型。data 的内容见 03 第 4.1 节“推理回传”一行。 */
export interface ReasoningReplay { wireFormat: ProtocolId; providerId: ProviderId; modelId: string; data: JsonValue }

/**
 * 参数结构只用 JSON Schema 的 type、properties、required、items、enum、description、additionalProperties（03 第 2.1 节规则 4）。
 * 03 没给出写法，暂定为 JSON 对象；限定关键字由模型接入校验。
 */
export type JsonSchemaObject = { [key: string]: JsonValue };

/** 工具名限 ^[a-z][a-z0-9_]{0,63}$（03 第 2.1 节规则 4）。 */
export interface ModelToolDef { name: string; description: string; inputSchema: JsonSchemaObject }

/** 例 { kind: 'instruction', ref: '1234' }；取值清单归 04。 */
export type SegmentLabel = { kind: string; ref?: string };

export interface ModelCallMeta {
  /** 同 01 的 model.call_started.purpose。 */
  purpose: 'plan' | 'step' | 'summary' | 'test';
  /** 01 第 2.1 节；连接测试为空。 */
  scope: Scope;
  /** 该 Agent；连接测试为你；插件经 host.models.call 调用时为 { kind: 'plugin', pluginId }（03 第 3.3 节）。 */
  actor: ActorRef;
  /** 以插件名义调用且设了每日额度时，内核照 02 的 models.call 能力填（03 第 3.3 节）。 */
  pluginLimit?: { dailyLimitMicros: number; dailyLimitCurrency: string };
  /** 04 第 4.2 节的 ContextManifest（上下文由哪些段组成），由 04 存好；连接测试时由 03 生成一份。 */
  manifest: BlobRef;
  /** 04 第 4.2 节：纳入的指示、消息、结果回传、系统提示。 */
  includes: ContextIncludes;
  /** 04 第 4.2 节写进 model.call_started 的外来内容短名。没有就不传，不传空数组。 */
  sources?: readonly CallSource[];
  cause?: Seq;
}
