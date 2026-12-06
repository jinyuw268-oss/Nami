// 管线第 1 步“登记”（04 第 3.3 节第 2 条、第 5.3 节第 1 步、第 5.7 节）：一批调用的 tool.call_requested 同批写；
// 工具不存在、参数不合格、参数里有已保存的密钥的，紧接着写结束事件，不进判定。
import type { BlobStore, SecretHit, SecretRedactor, Tool } from '@product/contracts';
import { canonicalJson, json, type BlobRef, type DeclaredEffect, type EpochMs, type EventDraft, type JsonValue, type ToolCallFacts, type ToolCallId, type ToolCallRequestedData } from '@product/protocol';
import { sha256Hex, utf8Bytes } from '../digest.js';
import { failed, leakBlocked, requested, type CallScope } from './events.js';
import type { ToolOrigin } from './registry.js';

/** 参数的规范化 JSON 超过它就存成大块内容，事件里放 BlobRef（04 第 5.7 节）。 */
export const ARGS_INLINE_BYTES = 16 * 1024;

/** retryOf：04 第 5.6 节沙箱外重跑时指向原调用。 */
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

/** 返回同批要写的草稿（按调用顺序，每个调用的结束事件紧跟在它的 tool.call_requested 后面）和每个调用的登记结果。 */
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
    // 事实和摘要由参数算出，同一个密钥会再命中一次；只有参数里没命中时才拿它们的命中计数。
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
