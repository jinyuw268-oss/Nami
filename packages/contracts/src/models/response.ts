// 模型接入的回复与失败（03 第 2.2 节），以及发出清单 WireManifest（03 第 2.3 节）。
import type { BlobRef, CostEstimate, ModelCallId, ModelFailureKind, ModelRef, ParsedToolCall, ProtocolId, Seq, SentParams, StopReason, Usage } from '@product/protocol';
import type { ContentPart, ModelMessage, SegmentLabel } from './request.js';

export type ModelCallOutcome = { ok: true; response: ModelResponse } | { ok: false; failure: ModelFailure };

export interface ModelResponse {
  /** 成功的那一次尝试。 */
  callId: ModelCallId; model: ModelRef;
  /** role=assistant；部件按 part 序号排列（编号规则见 03 第 4.3 至 4.5 节）。 */
  message: ModelMessage;
  toolCalls: ParsedToolCall[]; stopReason: StopReason;
  /** 03 第 11.1 节；没有价格时 cost 为 null（03 第 11.3 节）。 */
  usage: Usage; cost: CostEstimate | null;
  /** 含重试一共发了几次。 */
  attempts: number;
  /** model.call_finished 的序号，04 写 cause 用。 */
  finishedSeq: Seq;
}

/**
 * callId 为最后一次尝试；message 已去掉密钥（03 第 9.5 节）。
 * providerMessage：服务商在错误体或错误帧里写了话时，就是去掉密钥后的那句，给连接测试报告原话。
 * 没写 message 时本产品补的“服务返回 HTTP …”、超时、断网、准备阶段，都没有这一项。
*/
export interface ModelFailure {
  callId: ModelCallId; kind: ModelFailureKind; stage: 'prepare' | 'connect' | 'stream'; status?: number;
  message: string; retryable: boolean; attempts: number; providerMessage?: string;
  /** 前提检查不成立时没有任何事件，也就没有 failedSeq（03 第 5.3 节第 1 条）。 */
  failedSeq?: Seq;
}

/**
 * 发出清单（03 第 2.3 节）：model.call_started.input.wire 指向它（大块内容）。
 * 记实际发出的消息、部件、参数和原始请求，部件是经 model_input 出口脱敏之后的。
 */
export interface WireManifest {
  v: 1; model: ModelRef; wireFormat: ProtocolId; system?: SegmentRef; tools?: SegmentRef;
  messages: { role: ModelMessage['role']; label?: SegmentLabel; parts: SegmentRef[] }[];
  /** 03 第 5.2 节。 */
  params: SentParams;
  /** 只在兼容开关 recordRaw 打开时有（03 第 5.3 节第 8 条）。 */
  wireRequest?: BlobRef;
}
export interface SegmentRef { blob: BlobRef; kind: ContentPart['type'] | 'system' | 'tools'; estTokens: number }
