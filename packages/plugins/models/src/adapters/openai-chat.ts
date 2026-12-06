// OpenAI Chat Completions Request for writing (03 Section 4.1); analysis of flow in openai-chat-stream.ts.
import type { ContentPart, ImagePart, ModelMessage, ModelProvider, ModelRequest, ResolvedImages, ResolvedTarget, TextPart, WireRequest } from '@product/contracts';
import type { JsonValue, ModelFailureKind } from '@product/protocol';
import { maxOutputTokensOf } from '../wire.js';
import { asObject, asString, classifyHttp, sendReplay, type JsonObject } from './common.js';
import { OpenAIChatParser } from './openai-chat-stream.js';

type Built = WireRequest | { error: { kind: ModelFailureKind; message: string } };
type Msg = { role: string; [key: string]: JsonValue };

class MissingImage {
  readonly hash: string;
  constructor(hash: string) {
    this.hash = hash;
  }
}

function userContent(parts: readonly (TextPart | ImagePart)[], images: ResolvedImages): JsonValue {
  if (parts.every((p) => p.type === 'text')) return parts.map((p) => p.text).join('\n');
  return parts.map((p): JsonObject => {
    if (p.type === 'text') return { type: 'text', text: p.text };
    const img = Object.hasOwn(images, p.image.hash) ? images[p.image.hash] : undefined;
    if (img === undefined) throw new MissingImage(p.image.hash);
    const url = `data:${img.mime};base64,${img.base64}`;
    return { type: 'image_url', image_url: p.detail === undefined ? { url } : { url, detail: p.detail } };
  });
}

function assistantMessage(m: ModelMessage, target: ResolvedTarget): Msg {
  const text = m.content.filter((p): p is TextPart => p.type === 'text').map((p) => p.text).join('');
  const calls = m.content.flatMap((p) => (p.type === 'tool_call'
    ? [{ id: p.providerCallId, type: 'function', function: { name: p.name, arguments: JSON.stringify(p.args) } }] : []));
  const msg: Msg = { role: 'assistant', content: text === '' && calls.length > 0 ? null : text };
  if (target.compat.reasoningField === 'reasoning_content' && sendReplay(target.caps, m)) {
    const replayed = m.content.flatMap((p) => (p.type === 'reasoning' ? [asString(asObject(p.replay?.data)?.['reasoning_content'])] : []))
      .filter((r): r is string => r !== undefined);
    if (replayed.length > 0) msg['reasoning_content'] = replayed.join('');
  }
  if (calls.length > 0) msg['tool_calls'] = calls;
  return msg;
}

// 4.1: The results of the tool are text only; the pictures are included in a separate article user Message, follow this batch.tool After the news.
function toolMessages(m: ModelMessage, images: ResolvedImages): Msg[] {
  const out: Msg[] = [];
  const pictures: Msg[] = [];
  for (const p of m.content) {
    if (p.type !== 'tool_result') continue;
    const text = p.content.filter((c): c is TextPart => c.type === 'text').map((c) => c.text).join('\n');
    out.push({ role: 'tool', tool_call_id: p.providerCallId, content: text });
    const imgs = p.content.filter((c): c is ImagePart => c.type === 'image');
    if (imgs.length > 0) pictures.push({ role: 'user', content: userContent([{ type: 'text', text: `工具调用 ${p.providerCallId} 返回的图片：` }, ...imgs], images) });
  }
  return [...out, ...pictures];
}

function messagesOf(req: ModelRequest, target: ResolvedTarget, images: ResolvedImages): Msg[] {
  const out: Msg[] = req.system === undefined ? [] : [{ role: target.compat.systemRole, content: req.system }];
  for (const m of req.messages) {
    if (m.role === 'assistant') out.push(assistantMessage(m, target));
    else if (m.role === 'tool') out.push(...toolMessages(m, images));
    else {
      const parts = m.content.filter((p: ContentPart): p is TextPart | ImagePart => p.type === 'text' || p.type === 'image');
      const content = userContent(parts, images);
      const last = out[out.length - 1];
      // 2.1 Rule 5: Two consecutive articles user Merge; both strings are attached or all are converted to widget arrays.
      if (last?.role === 'user' && typeof last['content'] === 'string' && typeof content === 'string') last['content'] = `${last['content']}\n${content}`;
      else if (last?.role === 'user') last['content'] = [...asParts(last['content']), ...asParts(content)];
      else out.push({ role: 'user', content });
    }
  }
  return out;
}

function asParts(content: JsonValue | undefined): JsonValue[] {
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  return Array.isArray(content) ? [...content] : [];
}

function thinkingOn(req: ModelRequest): boolean {
  const r = req.reasoning;
  return r === undefined || (!('off' in r) && r.effort !== 'none');
}

function toolChoiceOf(req: ModelRequest, target: ResolvedTarget): JsonValue | undefined {
  const c = req.toolChoice;
  if (c === undefined) return undefined;
  const value: JsonValue = typeof c === 'string' ? c : { type: 'function', function: { name: c.name } };
  // DeepSeek When I was thinking.tool_choice Only auto or none (03 Section 4.1); tentatively issued reasoningField=reasoning_content Recognize this service and down to auto.
  if (target.compat.reasoningField === 'reasoning_content' && thinkingOn(req) && c !== 'auto' && c !== 'none') return 'auto';
  return value;
}

// Provisional: DeepSeek Category I (Class I)reasoningField=reasoning_content)thinking:{type♪ Turn off thinking, the rest reasoning_effort:none.
function reasoningOf(req: ModelRequest, target: ResolvedTarget): JsonObject {
  const r = req.reasoning;
  if (r === undefined) return {};
  const off = 'off' in r || r.effort === 'none';
  if (off) return target.compat.reasoningField === 'reasoning_content' ? { thinking: { type: 'disabled' } } : { reasoning_effort: 'none' };
  return { reasoning_effort: r.effort };
}

export function buildChatRequest(req: ModelRequest, target: ResolvedTarget, images: ResolvedImages): Built {
  const { compat, caps } = target;
  let messages: Msg[];
  try {
    messages = messagesOf(req, target, images);
  } catch (e) {
    if (!(e instanceof MissingImage)) throw e;
    // Expected failure: images There's no picture.
    return { error: { kind: 'invalid_request', message: `图片 ${e.hash} 的内容没有取到` } };
  }
  const tools = (req.tools ?? []).map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
  const choice = tools.length > 0 && compat.sendToolChoice ? toolChoiceOf(req, target) : undefined;
  const parallel = tools.length > 0 && compat.parallelToolCalls !== 'omit' ? { parallel_tool_calls: compat.parallelToolCalls === 'true' } : {};
  const body: JsonObject = {
    ...compat.extraBody,
    model: target.modelId,
    messages,
    ...(tools.length > 0 ? { tools } : {}),
    ...(choice === undefined ? {} : { tool_choice: choice }),
    ...parallel,
    [compat.maxTokensField]: maxOutputTokensOf(req, caps),
    ...(req.temperature !== undefined && caps.params.temperature !== false ? { temperature: req.temperature } : {}),
    ...(req.stop !== undefined && caps.params.stop !== false ? { stop: req.stop } : {}),
    ...reasoningOf(req, target),
    stream: true,
    ...(compat.streamUsage ? { stream_options: { include_usage: true } } : {}),
  };
  return { method: 'POST', path: '/chat/completions', headers: { 'content-type': 'application/json', accept: 'text/event-stream' }, body: JSON.stringify(body) };
}

export const openaiChat: ModelProvider = {
  wireFormat: 'openai_chat',
  displayName: 'OpenAI Chat Completions',
  buildRequest: buildChatRequest,
  createParser: () => new OpenAIChatParser(),
  classifyError: classifyHttp,
};
