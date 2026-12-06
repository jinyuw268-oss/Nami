// 上下文（04 第 4 节）：段的顺序、上下文清单 ContextManifest、超长时压缩。归 E2（分工计划第 13.6 节）。
export { SEGMENT_ORDER } from './order.js';
export { buildManifest, type ManifestInput, type ManifestSegmentInput } from './manifest.js';
export {
  COMPACTION_DEFAULTS, compactionAction, estimateContext, needsCompaction, overflowAfterCompaction, planCompaction, tokensForBytes,
  type CompactionAction, type CompactionLimits, type CompactionPlan,
} from './compaction.js';
export { renderFactDigest, renderSummarySegment, SUMMARY_PROMPT, type FactDigestInput } from './summary.js';
