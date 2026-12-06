// Anthropic Messages Request for writing (03 Section 4.1); analysis of flow in anthropic-stream.ts.
import type { ContentPart, HeaderMap, ModelMessage, ModelProvider, ModelRequest, ResolvedImages, ResolvedTarget, WireRequest } from '@product/contracts';
import type { JsonValue, ModelFailureKind } from '@product/protocol';
import { maxOutputTokensOf } from '../wire.js';
import { AnthropicParser } from './anthropic-stream.js';
import { asObject, classifyHttp, sendReplay, type JsonObject } from './common.js';

type Built = WireRequest | { error: { kind: ModelFailureKind; message: string } };
type Block = { type: string; [key: string]: JsonValue };

function imageBlock(hash: string, images: ResolvedImages): Block | undefined {
  const img = Object.hasOwn(images, hash) ? images[hash] : undefined;
  return img === undefined ? undefined : { type: 'image', source: { type: 'base64', media_type: img.mime, data: img.base64 } };
}

function contentOf(m: ModelMessage, target: ResolvedTarget, images: ResolvedImages): Block[] | string {
  const blocks: Block[] = [];
  const replay = m.role === 'assistant' && sendReplay(target.caps, m);
  for (const p of m.content) {
    const b = blockOf(p, replay, images);
    if (typeof b === 'string') return b;
    if (b !== undefined) blocks.push(b);
  }
  return blocks;
}

// Returns string to missing figure (images I don't have this one in there.undefined Means this part is not going to go.
function blockOf(p: ContentPart, replay: boolean, images: ResolvedImages): Block | string | undefined {
  switch (p.type) {
    case 'text': return { type: 'text', text: p.text };
    case 'image': return imageBlock(p.image.hash, images) ?? p.image.hash;
    case 'tool_call': return { type: 'tool_use', id: p.providerCallId, name: p.name, input: p.args };
    case 'tool_result': {
      const content: Block[] = [];
      for (const c of p.content) {
        if (c.type === 'text') content.push({ type: 'text', text: c.text });
        else {
          const img = imageBlock(c.image.hash, images);
          if (img === undefined) return c.image.hash;
          content.push(img);
        }
      }
      return { type: 'tool_result', tool_use_id: p.providerCallId, content, is_error: p.isError };
    }
    case 'reasoning': {
      const data = asObject(p.replay?.data);
      return replay && data !== undefined && typeof data['type'] === 'string' ? { ...data, type: data['type'] } : undefined;
    }
  }
}

function toolChoiceOf(req: ModelRequest, parallel: 'true' | 'false' | 'omit'): JsonObject | undefined {
  const c = req.toolChoice;
  let choice: JsonObject | undefined;
  if (c === 'auto') choice = { type: 'auto' };
  else if (c === 'none') choice = { type: 'none' };
  else if (c === 'required') choice = { type: 'any' };
  else if (c !== undefined) choice = { type: 'tool', name: c.name };
  if (parallel !== 'false') return choice;
  return { ...(choice ?? { type: 'auto' }), disable_parallel_tool_use: true };
}

// Section 4.1: Thinking only about the strengthening of switches; Anthropic Official thinking and effort The combination was not verified, so it was temporarily applied.DeepSeek The way in which the text is written (in English).enabled/disabled Add output_config.effort).
function reasoningOf(req: ModelRequest): JsonObject {
  const r = req.reasoning;
  if (r === undefined) return {};
  if ('off' in r || r.effort === 'none') return { thinking: { type: 'disabled' } };
  return { thinking: { type: 'enabled' }, output_config: { effort: r.effort } };
}

export function buildAnthropicRequest(req: ModelRequest, target: ResolvedTarget, images: ResolvedImages): Built {
  const { compat, caps } = target;
  const messages: { role: 'user' | 'assistant'; content: Block[] }[] = [];
  for (const m of req.messages) {
    const content = contentOf(m, target, images);
    if (typeof content === 'string') return { error: { kind: 'invalid_request', message: `图片 ${content} 的内容没有取到` } };
    if (content.length === 0) continue;
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    const last = messages[messages.length - 1];
    if (last?.role === role) last.content.push(...content);   // 2.1 Rule 5: Consequence of roles tool Results go hand in hand user)
    else messages.push({ role, content });
  }
  const explicitCache = compat.cacheBreakpoints && caps.caching === 'explicit';
  if (explicitCache) {
    const lastBlock = messages[messages.length - 1]?.content.at(-1);
    if (lastBlock !== undefined) lastBlock['cache_control'] = { type: 'ephemeral' };
  }
  const tools = (req.tools ?? []).map((t, i, all) => ({
    name: t.name, description: t.description, input_schema: t.inputSchema,
    ...(explicitCache && i === all.length - 1 ? { cache_control: { type: 'ephemeral' } } : {}),
  }));
  const system = req.system === undefined ? {}
    : { system: explicitCache ? [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }] : req.system };
  const choice = tools.length > 0 && compat.sendToolChoice ? toolChoiceOf(req, compat.parallelToolCalls) : undefined;
  const body: JsonObject = {
    ...compat.extraBody,
    model: target.modelId,
    max_tokens: maxOutputTokensOf(req, caps),   // 4.1 This formulation must be completed
    ...system,
    messages,
    ...(tools.length > 0 ? { tools } : {}),
    ...(choice === undefined ? {} : { tool_choice: choice }),
    ...(req.stop !== undefined && caps.params.stop !== false ? { stop_sequences: req.stop } : {}),
    ...reasoningOf(req),
    stream: true,
  };
  const headers: HeaderMap = { 'content-type': 'application/json', accept: 'text/event-stream' };
  if (compat.anthropicVersion !== null) headers['anthropic-version'] = compat.anthropicVersion;
  return { method: 'POST', path: '/v1/messages', headers, body: JSON.stringify(body) };
}

export const anthropicMessages: ModelProvider = {
  wireFormat: 'anthropic_messages',
  displayName: 'Anthropic Messages',
  buildRequest: buildAnthropicRequest,
  createParser: () => new AnthropicParser(),
  classifyError: classifyHttp,
};
