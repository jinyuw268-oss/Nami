// Step 1 of the pipeline "Registration" (04 Section 3.3 Article 2, 5.3 Step 1, 5.7): a call tool.call_requested (a) The same;
// Tools do not exist, parameters are not satisfactory, and if there are saved keys in the parameters, write the event to end, not to go into judgement.
import type { BlobStore, SecretHit, SecretRedactor, Tool } from '@product/contracts';
import { canonicalJson, json, type BlobRef, type DeclaredEffect, type EpochMs, type EventDraft, type JsonValue, type ToolCallFacts, type ToolCallId, type ToolCallRequestedData } from '@product/protocol';
import { sha256Hex, utf8Bytes } from '../digest.js';
import { failed, leakBlocked, requested, type CallScope } from './events.js';
import type { ToolOrigin } from './registry.js';

/** Normalization of parameters JSON It's a big piece of material, and it's in the event.BlobRef (04 Section 5.7)*/
export const ARGS_INLINE_BYTES = 16 * 1024;

/** retryOf 04 When reruning outside the sandbox section 5.6 point to the original call.*/
export interface BatchCall { toolCallId: ToolCallId; name: string; args: unknown; retryOf?: ToolCallId }

export type Registered =
  | { kind: 'ok'; call: BatchCall; tool: Tool; origin: ToolOrigin; args: unknown; facts: ToolCallFacts; summary: string; argsHash: string; declaredEffect?: DeclaredEffect }
  | { kind: 'failed'; call: BatchCall; error: { kind: 'unknown_tool' | 'invalid_args' | 'secret_in_args'; message: string } };

export interface RegisterDeps {
  redactor: SecretRedactor;
  blobs: BlobStore;
  now(): EpochMs;
  providerOf(tool: Tool): ToolOrigin | undefined;
}

const jsonValue = json();

/** Returns drafts to be written in the same batch (in order of call, each call ending event follows it tool.call_requested And every call.*/
export async function registerBatch(
  calls: readonly BatchCall[], tools: readonly Tool[], scope: CallScope & { workspace: string }, deps: RegisterDeps,
): Promise<{ drafts: EventDraft[]; items: Registered[] }> {
  const drafts: EventDraft[] = [];
  const items: Registered[] = [];
  for (const [batchIndex, call] of calls.entries()) {
    const checked = jsonValue.check(call.args);
    const redactedArgs = deps.redactor.redactJson(checked.ok ? checked.value : null, 'tool_args');
    const hits: SecretHit[] = [...redactedArgs.hits];
    const { args, argsHash, blobs } = await storeArgs(redactedArgs.value, deps.blobs);
    const base = { toolCallId: call.toolCallId, agentId: scope.agentId, modelCallId: scope.modelCallId, args, argsHash, batchIndex, batchSize: calls.length,
      ...(call.retryOf === undefined ? {} : { retryOf: call.retryOf }) };
    const fail = (kind: 'unknown_tool' | 'invalid_args' | 'secret_in_args', message: string, data: ToolCallRequestedData): void => {
      drafts.push(requested(scope, data, blobs), failed(scope, { toolCallId: call.toolCallId, error: { kind, message }, started: false }));
      if (kind === 'secret_in_args') drafts.push(...leakBlocked(scope, call.toolCallId, 'tool_args', hits, deps.now(), { eventType: 'tool.call_requested' }));
      items.push({ kind: 'failed', call, error: { kind, message } });
    };
    const tool = tools.find((t) => t.name === call.name);
    if (tool === undefined) {
      fail('unknown_tool', `没有这个工具：${call.name}`, { ...base, tool: call.name, category: 'unknown', readOnly: false, summary: call.name, facts: {} });
      continue;
    }
    const origin = deps.providerOf(tool);
    if (origin === undefined) throw new Error(`工具 ${tool.name} 不是登记处给的，查不到提供者`);
    const known = {
      ...base, tool: tool.name, category: tool.category, readOnly: tool.readOnly, providerId: origin.providerId, providerTrust: origin.trust,
      ...(tool.layer === undefined ? {} : { layer: tool.layer }),
    };
    const parsed = checked.ok ? tool.validate(call.args) : { error: '参数不是 JSON' };
    if (typeof parsed === 'object' && parsed !== null && 'error' in parsed && typeof parsed.error === 'string') {
      const summary = `${tool.title}（参数不合格）`;
      const facts: ToolCallFacts = { tool: tool.name, category: tool.category, readOnly: tool.readOnly, summary, ...(tool.layer === undefined ? {} : { layer: tool.layer }) };
      fail('invalid_args', parsed.error, { ...known, summary, facts });
      continue;
    }
    const facts = deps.redactor.redactJson(asJson(tool.facts(parsed, { agentId: scope.agentId, rootTaskId: scope.rootTaskId, workspace: scope.workspace })), 'tool_args');
    const summary = deps.redactor.redact(tool.summarize(parsed), 'tool_args');
    // Facts and summaries are calculated by parameters, the same key hits again; only when the parameter hits, they count.
    if (hits.length === 0) hits.push(...facts.hits, ...summary.hits);
    const safeFacts = { ...(facts.value as object), summary: summary.value } as ToolCallFacts;
    if (hits.length > 0) {
      fail('secret_in_args', '参数里有已保存的密钥，没有执行', { ...known, summary: summary.value, facts: safeFacts });
      continue;
    }
    const declaredEffect = tool.declaredEffect?.(parsed);
    const effect = declaredEffect === undefined ? {} : { declaredEffect };
    drafts.push(requested(scope, { ...known, summary: summary.value, facts: safeFacts, ...effect }, blobs));
    items.push({ kind: 'ok', call, tool, origin, args: parsed, facts: safeFacts, summary: summary.value, argsHash, ...effect });
  }
  return { drafts, items };
}

function asJson(facts: ToolCallFacts): JsonValue {
  const checked = jsonValue.check(facts);
  if (!checked.ok) throw new Error(`工具算出的事实不是 JSON：${checked.issues.map((i) => i.path).join('、')}`);
  return checked.value;
}

async function storeArgs(value: JsonValue, blobs: BlobStore): Promise<{ args: JsonValue | BlobRef; argsHash: string; blobs: BlobRef[] }> {
  const text = canonicalJson(value);
  if (!text.ok) throw new Error('脱敏后的参数写不成 JSON');
  const bytes = utf8Bytes(text.value);
  const argsHash = sha256Hex(bytes);
  if (bytes.length <= ARGS_INLINE_BYTES) return { args: value, argsHash, blobs: [] };
  const ref = await blobs.put(bytes, 'application/json');
  return { args: ref, argsHash, blobs: [ref] };
}
