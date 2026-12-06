// The context of a single model: compression, summary, list... to be removed from the loop to avoid single files exceeding the line ceiling.
import type { AssignmentJob, BlobStore, ModelMessage, Tool } from '@product/contracts';
import type { AssignmentError, BlobRef, CallSource, ContextIncludes, ModelCallId, Scope } from '@product/protocol';
import { canonicalJson, summarizeCallSources } from '@product/protocol';
import { buildManifest, overflowAfterCompaction, SUMMARY_PROMPT, type CompactionPlan, type ManifestSegmentInput } from '../context/index.js';
import { utf8Bytes } from '../digest.js';
import type { History } from './history.js';
import type { AttachmentPack } from './attachment-context.js';

type Section = [ManifestSegmentInput['kind'], unknown];
type RunEnd = { outcome: 'failed' | 'interrupted' | 'completed' | 'cancelled'; error?: AssignmentError };

export interface ModelCallHost {
  job: AssignmentJob;
  blobs: BlobStore;
  history: History;
  scope(): Scope;
  fail(kind: AssignmentError['kind'], message: string, modelCallId?: ModelCallId): RunEnd;
  summarize(system: string, task: string, replaced: ModelMessage[]): Promise<{ message: ModelMessage; callId: ModelCallId } | undefined>;
  append(data: { method: 'truncate' | 'summary'; summaryCallId?: ModelCallId; replacedSteps: CompactionPlan['replace']; tokensBefore: number; tokensAfter: number; summary?: BlobRef; digest: BlobRef }): Promise<unknown>;
}

const OVERFLOW_TEXT = '上下文超过模型容量，压缩后仍放不下；请换一个容量更大的模型重试';

/** Annex ref♪ File name. Empty name skips, same ref Stay for the first time.*/
export function attachmentSourceNames(items: readonly { ref: string; name: string }[]): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  for (const item of items) {
    const name = item.name.trim();
    if (name === '' || names.has(item.ref)) continue;
    names.set(item.ref, name);
  }
  return names;
}

export function manifestFields(listed: { ref: BlobRef; sources?: readonly CallSource[] }): { manifest: BlobRef; sources?: readonly CallSource[] } {
  return { manifest: listed.ref, ...(listed.sources === undefined ? {} : { sources: listed.sources }) };
}

export async function compactHistory(
  host: ModelCallHost, plan: CompactionPlan, at: { system: string; task: string; fixed: number; estTokens: number; capacity: number | null },
): Promise<RunEnd | undefined> {
  const digest = host.history.digest();
  const summarized = await host.summarize(at.system, at.task, host.history.replaced(plan));
  const head: ModelMessage = { role: 'user', label: { kind: 'summary' }, content: [{ type: 'text', text: summarized === undefined ? digest : `${digest}\n\n【模型摘要（未核实）】` }] };
  host.history.compact(plan, summarized === undefined ? [head] : [head, summarized.message]);
  const tokensAfter = host.history.estimate(at.fixed);
  const json = summarized === undefined ? undefined : canonicalJson(summarized.message);
  if (json !== undefined && !json.ok) throw new Error('摘要写不成 JSON');
  const summary = json === undefined ? undefined : await host.blobs.put(utf8Bytes(json.value), 'application/json');
  const digestBlob = await host.blobs.put(utf8Bytes(digest), 'text/plain');
  await host.append({
    method: summarized === undefined ? 'truncate' : 'summary', ...(summarized === undefined ? {} : { summaryCallId: summarized.callId }),
    replacedSteps: plan.replace, tokensBefore: at.estTokens, tokensAfter,
    ...(summary === undefined ? {} : { summary }), digest: digestBlob,
  });
  if (at.capacity !== null && overflowAfterCompaction(tokensAfter, at.capacity)) return host.fail('context_overflow', OVERFLOW_TEXT);
  return undefined;
}

/** Source of a tool result in the historical section (04 Section 5.4, 10)SR-60...the file tool uses the path in fact, other tools call the logo.*/
export interface ToolResultSource { kind: 'tool_result'; ref: string }

/** The call point in the registration event: the first path in the file type to take the fact, the rest with the "Toolname: Call ID". I can't tell it's not.*/
export function toolSourceRef(event: { data: unknown }): { toolCallId: string; ref: string } | undefined {
  const data = event.data;
  if (data === null || typeof data !== 'object') return undefined;
  const toolCallId = Reflect.get(data, 'toolCallId');
  const tool = Reflect.get(data, 'tool');
  const facts = Reflect.get(data, 'facts');
  if (typeof toolCallId !== 'string' || typeof tool !== 'string') return undefined;
  const listed = facts !== null && typeof facts === 'object' ? Reflect.get(facts, 'paths') : undefined;
  const file = Array.isArray(listed) ? listed.flatMap((entry) => {
    if (entry === null || typeof entry !== 'object') return [];
    const path = Reflect.get(entry, 'path');
    return typeof path === 'string' && path !== '' ? [path] : [];
  })[0] : undefined;
  return { toolCallId, ref: file ?? `${tool}:${toolCallId}` };
}

/** The sequenced entry and exit of the historical section. Not in the register.*/
export async function toolResultSources(history: readonly ModelMessage[], requested: AsyncIterable<{ type: string; data: unknown }>): Promise<ToolResultSource[]> {
  const refs = new Map<string, string>();
  for await (const event of requested) {
    if (event.type !== 'tool.call_requested') continue;
    const found = toolSourceRef(event);
    if (found !== undefined) refs.set(found.toolCallId, found.ref);
  }
  const out: ToolResultSource[] = [];
  for (const message of history) {
    if (message.role !== 'tool') continue;
    for (const part of message.content) {
      if (part.type !== 'tool_result') continue;
      const ref = refs.get(part.toolCallId);
      if (ref === undefined || ref === '') continue;
      out.push({ kind: 'tool_result', ref });
    }
  }
  return out;
}

export async function contextManifest(
  host: Pick<ModelCallHost, 'job' | 'blobs' | 'history'>, sections: Section[], tools: Tool[], includes: ContextIncludes,
  providerOf: (tool: Tool) => { providerId: string } | undefined, rulesVersion: string, step: number,
  pack?: Pick<AttachmentPack, 'externalTask' | 'externalInstructions'>,
  names?: ReadonlyMap<string, string>,
  requested?: AsyncIterable<{ type: string; data: unknown }>,
): Promise<{ ref: BlobRef; sources?: CallSource[] }> {
  const segments: ManifestSegmentInput[] = [];
  for (const [kind, value] of sections) {
    const text = canonicalJson(value);
    if (!text.ok) throw new Error(`上下文段 ${kind} 写不成 JSON`);
    const bytes = utf8Bytes(text.value);
    const fromHistory = kind === 'history' && Array.isArray(value) && requested !== undefined ? await toolResultSources(value, requested) : [];
    const external = kind === 'task' ? pack?.externalTask ?? [] : kind === 'instructions' ? pack?.externalInstructions ?? [] : kind === 'history' ? [...fromHistory] : [];
    segments.push({ kind, blob: await host.blobs.put(bytes, 'application/json'), bytes: bytes.length, ...(external.length === 0 ? {} : { external }) });
  }
  const compacted = host.history.compactedThrough();
  const manifest = buildManifest({
    agentId: host.job.agent.agentId, assignmentId: host.job.assignmentId, step, modelRef: host.job.modelRef, rulesVersion,
    tools: tools.map((t) => ({ name: t.name, providerId: providerOf(t)?.providerId ?? 'unknown', inputSchema: t.inputSchema })), segments, includes,
    ...(compacted === undefined ? {} : { compactedThroughStep: compacted }),
  });
  const sources = summarizeCallSources(manifest.externalSources, (source) => (source.kind === 'attachment' ? names?.get(source.ref) ?? source.ref : source.ref));
  const manifestText = canonicalJson(manifest);
  if (!manifestText.ok) throw new Error('上下文清单写不成 JSON');
  const ref = await host.blobs.put(utf8Bytes(manifestText.value), 'application/json');
  return sources === undefined ? { ref } : { ref, sources };
}

export { SUMMARY_PROMPT };
