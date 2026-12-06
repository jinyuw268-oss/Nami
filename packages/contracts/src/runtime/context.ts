// 上下文清单（04 第 4.1、4.2 节）：每次模型调用由做事循环组好，随调用交给 03（ModelCallMeta.manifest），存为大块内容，
// model.call_started.input.manifest 指向它；阶段 2 验收第 13 条和不变量 I-20 靠它核对。
import type { AgentId, AssignmentId, BlobRef, ContextIncludes, ModelRef, Seq } from '@product/protocol';

/** 上下文的段，按这个顺序拼（04 第 4.1 节）。 */
export type SegmentKind = 'rules' | 'identity' | 'memory' | 'skills_index' | 'task' | 'instructions' | 'summary' | 'history' | 'inbox';

export interface ContextManifest {
  v: 1;
  agentId: AgentId;
  assignmentId: AssignmentId;
  /** 本委派的第几步，从 1 起。 */
  step: number;
  modelRef: ModelRef;
  rulesVersion: string;
  /** 这一次能用的工具；schemaHash 是工具 inputSchema 规范化后的 SHA-256（04 第 5.7 节末条）。 */
  tools: { name: string; providerId: string; schemaHash: string }[];
  /** 按顺序；内容按摘要去重存放。 */
  segments: { kind: SegmentKind; blob: BlobRef; estTokens: number; sources?: Seq[] }[];
  includes: ContextIncludes;
  /**
   * 每段外来内容的出处（10 SR-60）：segment 是 segments 的下标；kind 如 'tool_result'、'upstream'、'message'、'mcp'、'skill'、'memory'；
   * ref 为对应的标识。
   */
  externalSources: { segment: number; kind: string; ref: string }[];
  /** 已被摘要取代的最后一步。 */
  compactedThroughStep?: number;
  estTokens: number;
}
