// Writing adapter (extension point)model_provider 03 Section 3.2) and the capacity to enter into force (Section 7.2).
// By default achieves three pure functions: no connection, no key, no reading clock; the head of assurance is accessed by model (03 Section 9.4).
import type { CompatFlags, JsonValue, ModelCapabilities, ModelFailureKind, ProtocolId, ProviderId, StopReason, Usage } from '@product/protocol';
import type { Clock } from '../plugin/index.js';
import type { DiscoveredModel } from './gateway.js';
import type { ModelRequest } from './request.js';

/** A way to write.*/
export interface ModelProvider {
  readonly wireFormat: ProtocolId;
  readonly displayName: string;
  /** Section 4.1.images The model access body first removes the large pieces of the contents; the drawings in the request are images If you can't find it, you can go back.invalid_request. */
  buildRequest?(req: ModelRequest, target: ResolvedTarget, images: ResolvedImages): WireRequest | { error: { kind: ModelFailureKind; message: string } };
  /** 03 Sections 4.3 to 4.5, each call for a new one.*/
  createParser?(): StreamParser;
  /** Section 6.1.*/
  classifyError?(status: number, headers: HeaderMap, body: string): ProviderErrorInfo;
  /** Section 7.3.*/
  discovery?: { listRequest(t: ResolvedTarget): WireRequest; parseList(body: string): DiscoveredModel[] };
  /** Self-banded transmissions are realized only for this: script-based false model (03 Section 14), not later HTTP Write.*/
  stream?(req: ModelRequest, target: ResolvedTarget, ctx: { signal: AbortSignal; clock: Clock }): AsyncIterable<ProviderStreamEvent>;
}

/** Capacity to enter into force: results after four layers are synthesized; sources. The key is the path of the field (03 Section 7.2).*/
export type EffectiveCapabilities = ModelCapabilities & { sources: Record<string, 'user' | 'tested' | 'discovered' | 'catalog' | 'unknown'> };

/** A map taken: base64 No, I don't.`data:`Prefix.*/
export interface ResolvedImage { mime: string; base64: string }
/** The key is...BlobRef.hash;in the absence of a map, an empty object.*/
export type ResolvedImages = Record<string, ResolvedImage>;

export interface ResolvedTarget { providerId: ProviderId; modelId: string; baseUrl: string; compat: CompatFlags; caps: EffectiveCapabilities }
/** Without the power of authority.*/
export interface WireRequest { method: 'POST' | 'GET'; path: string; headers: HeaderMap; body?: string }
export type HeaderMap = Record<string, string>;
export type SseEvent = { event?: string; data: string } | { comment: string };
/** end: Call when connection is normally closed.*/
export interface StreamParser { feed(ev: SseEvent): ProviderStreamEvent[]; end(): ProviderStreamEvent[] }

/** part The part is the serial number in this assistant message, and the model accesss it to put the footage to the same component.*/
export type ProviderStreamEvent =
  | { t: 'meta'; providerResponseId?: string }
  /** ping The safety; the realization of the transport by the belt means that the connection is alive.*/
  | { t: 'keepalive' }
  | { t: 'text'; part: number; text: string; refusal?: boolean }
  | { t: 'reasoning'; part: number; text: string; form: 'full' | 'summary' }
  | { t: 'reasoning_done'; part: number; replay?: JsonValue; redacted?: boolean }
  | { t: 'tool_start'; part: number; providerCallId?: string; name: string }
  | { t: 'tool_args'; part: number; text: string }
  /** Some of them end up giving them the full text.*/
  | { t: 'tool_done'; part: number; fullArgs?: string }
  /** * Reproduced as currently valid by field; last available.*/
  | { t: 'usage'; usage: Usage }
  | { t: 'finish'; stopReason: StopReason; raw: string }
  /** 200 and then the mistakes came in the stream.*/
  | { t: 'error'; info: ProviderErrorInfo };

export interface ProviderErrorInfo { kind: ModelFailureKind; status?: number; providerCode?: string; message: string; retryAfterMs?: number; requestId?: string }
