// Preparation for dispatch (03 Section 2.3)WireManifest, Section 5.2 SentParams Section 5.3 Article 1: All text parts over model_input Exports,
// Each paragraph actually sent is stored in large blocks, and the list takes note of them and their parameters.
import type { BlobStore, ContentPart, EffectiveCapabilities, ModelRequest, SecretRedactor, SegmentRef, WireManifest } from '@product/contracts';
import type { BlobRef, SentParams } from '@product/protocol';

const FALLBACK_MAX_OUTPUT_CAP = 8_192;   // Section 7.2: Press the maximum output when unknown min (8192, context window / 4)
const IMAGE_TOKENS = 1_600;              // Section 7.5: All maps are valued at 1600

export function redactRequest(req: ModelRequest, redactor: SecretRedactor): { req: ModelRequest; redactions: number } {
  let redactions = 0;
  const text = (s: string): string => {
    const out = redactor.redact(s, 'model_input');
    redactions += out.hits.length;
    return out.value;
  };
  const part = (p: ContentPart): ContentPart => {
    switch (p.type) {
      case 'text': return { ...p, text: text(p.text) };
      case 'image': return p;
      case 'tool_call': {
        const out = redactor.redactJson(p.args, 'model_input');
        redactions += out.hits.length;
        return { ...p, args: out.value };
      }
      case 'tool_result': return { ...p, content: p.content.map((c) => (c.type === 'text' ? { ...c, text: text(c.text) } : c)) };
      case 'reasoning': return {
        ...p, ...(p.text === undefined ? {} : { text: text(p.text) }), ...(p.summary === undefined ? {} : { summary: text(p.summary) }),
      };
    }
  };
  const messages = req.messages.map((m) => ({ ...m, content: m.content.map(part) }));
  const system = req.system === undefined ? {} : { system: text(req.system) };
  return { req: { ...req, ...system, messages }, redactions };
}

/** Capability is "no support" and failure at the preparatory stage (03 Section 6.1 capability_missing); "unknown" copy, in the record.unverified. */
export function sentParams(req: ModelRequest, caps: EffectiveCapabilities): { sent: SentParams } | { missing: string } {
  const images = req.messages.reduce((n, m) => n + m.content.filter((p) => p.type === 'image'
    || (p.type === 'tool_result' && p.content.some((c) => c.type === 'image'))).length, 0);
  const tools = req.tools?.length ?? 0;
  if (images > 0 && caps.input.images === false) return { missing: '该模型不支持看图' };
  if (tools > 0 && caps.tools.supported === false) return { missing: '该模型不支持调用工具' };
  const dropped: string[] = [];
  if (req.temperature !== undefined && caps.params.temperature === false) dropped.push('temperature');
  if (req.stop !== undefined && caps.params.stop === false) dropped.push('stop');
  const unverified: SentParams['unverified'] = [];
  if (images > 0 && caps.input.images === null) unverified.push('images');
  if (tools > 0 && caps.tools.supported === null) unverified.push('tools');
  const effort = req.reasoning === undefined ? {} : { reasoningEffort: 'off' in req.reasoning ? 'off' as const : req.reasoning.effort };
  return {
    sent: {
      maxOutputTokens: maxOutputTokensOf(req, caps), ...effort,
      ...(req.toolChoice === undefined ? {} : { toolChoice: req.toolChoice }), tools, images, dropped, unverified,
    },
  };
}

/** actually sent out output caps; between adapter and params.maxOutputTokens Remember the same number.*/
export function maxOutputTokensOf(req: Pick<ModelRequest, 'maxOutputTokens'>, caps: EffectiveCapabilities): number {
  return req.maxOutputTokens ?? caps.maxOutputTokens ?? fallbackMaxOutput(caps.contextWindow);
}

/** 03 Section 7.2; upper limit when context is unknown (preparation stage stopped, here only bottoms).*/
function fallbackMaxOutput(contextWindow: number | null): number {
  return contextWindow === null ? FALLBACK_MAX_OUTPUT_CAP : Math.min(FALLBACK_MAX_OUTPUT_CAP, Math.floor(contextWindow / 4));
}

/** Section 7.5: ASCII Counts 1 character per 3 characters token (upwards) and one for each of the other characters (by code points); intended bias.*/
export function estimateTokens(text: string): number {
  let ascii = 0;
  let other = 0;
  for (const ch of text) {
    if (ch.charCodeAt(0) < 0x80) ascii += 1;
    else other += 1;
  }
  return Math.ceil(ascii / 3) + other;
}

function partTokens(p: ContentPart): number {
  if (p.type === 'image') return IMAGE_TOKENS;
  if (p.type === 'tool_result') return p.content.reduce((n, c) => n + (c.type === 'image' ? IMAGE_TOKENS : estimateTokens(c.text)), 0);
  return estimateTokens(JSON.stringify(p));
}

/** and writeWireManifest Noted.estInputTokens Same algorithm, except for large pieces (03 Section 3.1)estimateInputTokens). */
export function estimateInput(req: Pick<ModelRequest, 'system' | 'messages' | 'tools'>): number {
  const system = req.system === undefined ? 0 : estimateTokens(req.system);
  const tools = req.tools === undefined || req.tools.length === 0 ? 0 : estimateTokens(JSON.stringify(req.tools));
  return req.messages.reduce((n, m) => n + m.content.reduce((k, p) => k + partTokens(p), 0), system + tools);
}

async function putJson(blobs: Pick<BlobStore, 'put'>, value: unknown): Promise<BlobRef> {
  return blobs.put(new TextEncoder().encode(JSON.stringify(value)), 'application/json');
}

export async function writeWireManifest(blobs: Pick<BlobStore, 'put'>, req: ModelRequest, wire: WireManifest): Promise<{ ref: BlobRef; estInputTokens: number }> {
  let est = 0;
  const segment = async (value: unknown, kind: SegmentRef['kind'], estTokens: number): Promise<SegmentRef> => {
    est += estTokens;
    return { blob: await putJson(blobs, value), kind, estTokens };
  };
  const out: WireManifest = { ...wire, messages: [] };
  if (req.system !== undefined) out.system = await segment(req.system, 'system', estimateTokens(req.system));
  if (req.tools !== undefined && req.tools.length > 0) out.tools = await segment(req.tools, 'tools', estimateTokens(JSON.stringify(req.tools)));
  for (const m of req.messages) {
    const parts: SegmentRef[] = [];
    for (const p of m.content) parts.push(await segment(p, p.type, partTokens(p)));
    out.messages.push({ role: m.role, ...(m.label === undefined ? {} : { label: m.label }), parts });
  }
  return { ref: await putJson(blobs, out), estInputTokens: est };
}
