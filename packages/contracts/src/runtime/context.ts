// Context list (04 Section 4.1, 4.2): Each call from a model is organized by a circular and is sent to 03 (ModelCallMeta.manifest The blogger says:
// model.call_started.input.manifest Pointing at it; Stage 2 Acceptance and acceptance of Article 13 and non-variant I-20 Check it out.
import type { AgentId, AssignmentId, BlobRef, ContextIncludes, ModelRef, Seq } from '@product/protocol';

/** Paragraph in context, in this order (04 Section 4.1).*/
export type SegmentKind = 'rules' | 'identity' | 'memory' | 'skills_index' | 'task' | 'instructions' | 'summary' | 'history' | 'inbox';

export interface ContextManifest {
  v: 1;
  agentId: AgentId;
  assignmentId: AssignmentId;
  /** Step one of this assignment, starting at 1.*/
  step: number;
  modelRef: ModelRef;
  rulesVersion: string;
  /** The tools that are available for this time; schemaHash It's a tool.inputSchema-Attractively regulated.SHA-256 (04 Section 5.7 at the end)*/
  tools: { name: string; providerId: string; schemaHash: string }[];
  /** Ordered; contents re-sole by summary.*/
  segments: { kind: SegmentKind; blob: BlobRef; estTokens: number; sources?: Seq[] }[];
  includes: ContextIncludes;
  /**
   * Source of each external paragraph (10)SR-60): segment Yes.segments (a) Subscripts; kind Like 'tool_result','upstream','message','mcp','skill','memory';
   * ref For the corresponding markings.
   */
  externalSources: { segment: number; kind: string; ref: string }[];
  /** The last step has been replaced by a summary.*/
  compactedThroughStep?: number;
  estTokens: number;
}
