// Response and failure of model access (Section 2.2 of 03), and dispatch list WireManifest (03 Section 2.3 )
import type { BlobRef, CostEstimate, ModelCallId, ModelFailureKind, ModelRef, ParsedToolCall, ProtocolId, Seq, SentParams, StopReason, Usage } from '@product/protocol';
import type { ContentPart, ModelMessage, SegmentLabel } from './request.js';

export type ModelCallOutcome = { ok: true; response: ModelResponse } | { ok: false; failure: ModelFailure };

export interface ModelResponse {
  /** The one that worked.*/
  callId: ModelCallId; model: ModelRef;
  /** role=assistant;parts press part Serial numbering (see Sections 4.3 to 4.5 for the rules of serial numbering).*/
  message: ModelMessage;
  toolCalls: ParsedToolCall[]; stopReason: StopReason;
  /** Section 11.1; when no price exists cost Yes null (03 Section 11.3)*/
  usage: Usage; cost: CostEstimate | null;
  /** It's been retried a couple times.*/
  attempts: number;
  /** model.call_finished Serial number, 04.cause- Yes.*/
  finishedSeq: Seq;
}

/**
 * callId (a) For the last attempt; message Key removed (03 Section 9.5).
 * providerMessage: When the service provider writes in the wrong body or frame, it removes the key and gives the link test report the original.
 * I didn't write it.message The current product's service returns HTTP"For time, the net, the preparation, none of that.
*/
export interface ModelFailure {
  callId: ModelCallId; kind: ModelFailureKind; stage: 'prepare' | 'connect' | 'stream'; status?: number;
  message: string; retryable: boolean; attempts: number; providerMessage?: string;
  /** There's nothing going on when the pre-screening is not working.failedSeq (03 Section 5.3, Article 1). 13*/
  failedSeq?: Seq;
}

/**
 * Issue list (Section 2.3): model.call_started.input.wire Point it.
 * Record the actual message, the parts, the parameters and the original request, the parts are by the means of the model_input After the exit was dissensitized.
 */
export interface WireManifest {
  v: 1; model: ModelRef; wireFormat: ProtocolId; system?: SegmentRef; tools?: SegmentRef;
  messages: { role: ModelMessage['role']; label?: SegmentLabel; parts: SegmentRef[] }[];
  /** 03 Section 5.2.*/
  params: SentParams;
  /** Only compatible switches recordRaw Opened at (03 Section 5.3 Article 8).*/
  wireRequest?: BlobRef;
}
export interface SegmentRef { blob: BlobRef; kind: ContentPart['type'] | 'system' | 'tools'; estTokens: number }
