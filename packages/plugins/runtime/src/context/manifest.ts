// (d) The composition of the context list (04 Section 4.2): the content of the paragraph is stored in a circular large section, which is cited in the order in which it is presented, estimated and derived.
import type { ContextManifest, JsonSchemaObject, SegmentKind } from '@product/contracts';
import type { AgentId, AssignmentId, BlobRef, ContextIncludes, ModelRef, Seq } from '@product/protocol';
import { jsonSha256 } from '../digest.js';
import { SEGMENT_ORDER } from './order.js';
import { tokensForBytes } from './compaction.js';

export interface ManifestSegmentInput {
  kind: SegmentKind;
  blob: BlobRef;
  /** This part of the story.UTF-8 Bytes used to estimate token (04 Section 4.6)*/
  bytes: number;
  sources?: Seq[];
  /** Source of external content in this paragraph (10)SR-60), segment The bottom sign is filled out here.*/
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
  /** 04 Overall estimate calculated as 4.6 (last actual input)token Add bytes; take the sum of the bytes estimated by the bytes of the paragraphs when not given.*/
  estTokens?: number;
}

/** The sequence of the paragraphs is wrong, the tools are renamed, step Not the whole number from one, it's all a glitch. Throw it out.*/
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
