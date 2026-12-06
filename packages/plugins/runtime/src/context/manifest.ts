// 上下文清单的组装（04 第 4.2 节）：段的内容由做事循环先存成大块内容，这里只按顺序记下引用、估算和出处。
import type { ContextManifest, JsonSchemaObject, SegmentKind } from '@product/contracts';
import type { AgentId, AssignmentId, BlobRef, ContextIncludes, ModelRef, Seq } from '@product/protocol';
import { jsonSha256 } from '../digest.js';
import { SEGMENT_ORDER } from './order.js';
import { tokensForBytes } from './compaction.js';

export interface ManifestSegmentInput {
  kind: SegmentKind;
  blob: BlobRef;
  /** 这段内容的 UTF-8 字节数，用来估算 token（04 第 4.6 节）。 */
  bytes: number;
  sources?: Seq[];
  /** 这段里外来内容的出处（10 SR-60），segment 下标由这里填。 */
  external?: { kind: string; ref: string }[];
}

export interface ManifestInput {
  agentId: AgentId;
  assignmentId: AssignmentId;
  step: number;
  modelRef: ModelRef;
  rulesVersion: string;
  tools: { name: string; providerId: string; inputSchema: JsonSchemaObject }[];
  segments: ManifestSegmentInput[];
  includes: ContextIncludes;
  compactedThroughStep?: number;
  /** 按 04 第 4.6 节算好的整体估算（上次实际输入 token 加新增字节）；不给时取各段按字节估算之和。 */
  estTokens?: number;
}

/** 段的顺序错、工具重名、step 不是从 1 起的整数，都是做事循环的错，抛出。 */
export function buildManifest(input: ManifestInput): ContextManifest {
  if (!Number.isSafeInteger(input.step) || input.step < 1) throw new RangeError(`step 要从 1 起，实际是 ${input.step}`);
  let rank = 0;
  for (const segment of input.segments) {
    const at = SEGMENT_ORDER.indexOf(segment.kind);
    if (at < rank) throw new Error(`段的顺序不对：${segment.kind} 排在 ${SEGMENT_ORDER[rank] ?? ''} 后面（04 第 4.1 节）`);
    rank = at;
  }
  const names = new Set<string>();
  for (const tool of input.tools) {
    if (names.has(tool.name)) throw new Error(`工具重名：${tool.name}`);
    names.add(tool.name);
  }
  const segments = input.segments.map((s) => ({
    kind: s.kind, blob: s.blob, estTokens: tokensForBytes(s.bytes), ...(s.sources === undefined ? {} : { sources: s.sources }),
  }));
  const externalSources = input.segments.flatMap((s, segment) => (s.external ?? []).map((e) => ({ segment, kind: e.kind, ref: e.ref })));
  return {
    v: 1,
    agentId: input.agentId,
    assignmentId: input.assignmentId,
    step: input.step,
    modelRef: input.modelRef,
    rulesVersion: input.rulesVersion,
    tools: input.tools.map((t) => ({ name: t.name, providerId: t.providerId, schemaHash: jsonSha256(t.inputSchema) })),
    segments,
    includes: input.includes,
    externalSources,
    ...(input.compactedThroughStep === undefined ? {} : { compactedThroughStep: input.compactedThroughStep }),
    estTokens: input.estTokens ?? segments.reduce((sum, s) => sum + s.estTokens, 0),
  };
}
