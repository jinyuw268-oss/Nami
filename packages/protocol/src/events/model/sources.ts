// (Adviser 2026-12-03): model.call_started A popular external summary.
// From this ContextManifest.externalSources heavy by list, maximum 5; none omitted, no empty arrays written.
// label It's short name (web host, file path, MCP Server name, send Agent Name, attachment file name; entry of event by execution record journal The exit is dissensitized.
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

/** Articles 1 to 5; empty arrays not written.*/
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
