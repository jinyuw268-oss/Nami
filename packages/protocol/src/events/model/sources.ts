// （架构师 2026-12-03）：model.call_started 上给人看的外来内容摘要。
// 取自本次 ContextManifest.externalSources，按清单顺序去重，最多 5 条；一条都没有就省略，不写空数组。
// label 是短名（网页主机、文件路径、MCP 服务器名、发信 Agent 名、附件文件名）；写进事件后由执行记录的 journal 出口脱敏。
import { array, object, oneOf, optional, string, type Schema } from '../../schema.js';

export const EXTERNAL_SOURCE_KINDS = Object.freeze([
  'tool_result', 'upstream', 'message', 'mcp', 'skill', 'memory', 'attachment',
] as const);
export type ExternalSourceKind = (typeof EXTERNAL_SOURCE_KINDS)[number];

export interface CallSource {
  kind: ExternalSourceKind;
  label: string;
}

const KIND = new Set<string>(EXTERNAL_SOURCE_KINDS);
const nonEmpty = string({ minLength: 1 });

export const callSource: Schema<CallSource> = object({
  kind: oneOf(EXTERNAL_SOURCE_KINDS),
  label: nonEmpty,
});

/** 1 至 5 条；不写空数组。 */
export const callSources: Schema<CallSource[]> = array(callSource, { minLength: 1, maxLength: 5 });
export const optionalCallSources = optional(callSources);

export function summarizeCallSources(
  sources: readonly { kind: string; ref: string }[],
  labelOf: (source: { kind: string; ref: string }) => string,
): CallSource[] | undefined {
  const seen = new Set<string>();
  const out: CallSource[] = [];
  for (const source of sources) {
    if (!KIND.has(source.kind)) continue;
    const key = `${source.kind}\0${source.ref}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const label = labelOf(source).trim();
    if (label === '') continue;
    out.push({ kind: source.kind as ExternalSourceKind, label });
    if (out.length === 5) break;
  }
  return out.length === 0 ? undefined : out;
}
