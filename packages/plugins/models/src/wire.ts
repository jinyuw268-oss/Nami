// 发出前的准备（03 第 2.3 节 WireManifest、第 5.2 节 SentParams、第 5.3 节第 1 条）：全部文字部件过 model_input 出口，
// 实际发出的每一段存成大块内容，清单记下它们和参数。
import type { BlobStore, ContentPart, EffectiveCapabilities, ModelRequest, SecretRedactor, SegmentRef, WireManifest } from '@product/contracts';
import type { BlobRef, SentParams } from '@product/protocol';

const FALLBACK_MAX_OUTPUT_CAP = 8_192;   // 03 第 7.2 节：最大输出未知时按 min(8192, 上下文窗口 / 4)
const IMAGE_TOKENS = 1_600;              // 03 第 7.5 节：一张图一律按 1600 估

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

/** 能力为“不支持”就在准备阶段失败（03 第 6.1 节 capability_missing）；“未知”照发，记进 unverified。 */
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

/** 实际发出的输出上限；适配器发的与 params.maxOutputTokens 记的是同一个数。 */
export function maxOutputTokensOf(req: Pick<ModelRequest, 'maxOutputTokens'>, caps: EffectiveCapabilities): number {
  return req.maxOutputTokens ?? caps.maxOutputTokens ?? fallbackMaxOutput(caps.contextWindow);
}

/** 03 第 7.2 节；上下文长度也未知时（准备阶段已拦下，这里只兜底）取上限。 */
function fallbackMaxOutput(contextWindow: number | null): number {
  return contextWindow === null ? FALLBACK_MAX_OUTPUT_CAP : Math.min(FALLBACK_MAX_OUTPUT_CAP, Math.floor(contextWindow / 4));
}

/** 03 第 7.5 节：ASCII 字符每 3 个算 1 个 token（向上取整），其他字符（按码点）每个算 1 个；有意偏大。 */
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

/** 与 writeWireManifest 记下的 estInputTokens 同一算法，只是不存大块内容（03 第 3.1 节 estimateInputTokens）。 */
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
