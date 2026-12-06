// The package uses a common example of a double: a de-sensitizer with only one false key; a re-play and a convergence of flow traps.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import type {
  EffectiveCapabilities, ModelRequest, ProviderErrorInfo, ProviderStreamEvent, Redacted, RedactStream, ResolvedTarget, SecretHit, SecretRedactor, StreamParser,
} from '@product/contracts';
import type { CompatFlags, JsonValue, ProtocolId, StopReason, Usage } from '@product/protocol';
import { fakeSecret, loadCapture } from '@product/testkit';
import { toSseEvent } from '../src/adapters/common.js';
import { resolveCompat } from '../src/config.js';
import { SseReader } from '../src/sse.js';

export const SECRET = fakeSecret('model-key');

/** A dissensitizer with only one fake key, and keep the ending when it's flowing.L-1 characters (10 minimum approach of Section 4.4 rule 4)*/
export function testRedactor(): SecretRedactor {
  const label = '[已隐去：provider:scripted]';
  const redact = (text: string): Redacted<string> => {
    const hits: SecretHit[] = [];
    let at = text.indexOf(SECRET);
    while (at !== -1) {
      hits.push({ kind: 'stored', match: 'full', start: at, end: at + SECRET.length });
      at = text.indexOf(SECRET, at + SECRET.length);
    }
    return { value: text.split(SECRET).join(label), hits };
  };
  const walk = (v: JsonValue, hits: SecretHit[]): JsonValue => {
    if (typeof v === 'string') {
      const r = redact(v);
      hits.push(...r.hits);
      return r.value;
    }
    if (Array.isArray(v)) return v.map((x) => walk(x, hits));
    if (v === null || typeof v !== 'object') return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [redact(k).value, walk(x, hits)]));
  };
  return {
    version: '1',
    check: (text) => redact(text).hits,
    redact: (text) => redact(text),
    redactJson: (value) => {
      const hits: SecretHit[] = [];
      return { value: walk(value, hits), hits };
    },
    stream: (): RedactStream => {
      let pending = '';
      const hits: SecretHit[] = [];
      const take = (all: boolean): string => {
        const r = redact(pending);
        hits.push(...r.hits);
        const keep = all ? 0 : Math.min(SECRET.length - 1, r.value.length);
        const out = r.value.slice(0, r.value.length - keep);
        pending = r.value.slice(r.value.length - keep);
        return out;
      };
      return { push: (chunk) => { pending += chunk; return take(false); }, flush: () => take(true), hits };
    },
  };
}

export const CAPTURES = fileURLToPath(new URL('../../../../../fixtures/stream-captures/', import.meta.url));

/** Feed a piece of a fluid trap as it is.SSE Read layer decompositioner (11 § 5.5)T1); byteByByte You feed only one byte at a time.*/
export async function replayCapture(parser: StreamParser, name: string, byteByByte = false): Promise<ProviderStreamEvent[]> {
  const capture = await loadCapture(CAPTURES, name);
  const reader = new SseReader();
  const out: ProviderStreamEvent[] = [];
  const pieces = capture.chunks.map((c) => c.bytes);
  for (const bytes of byteByByte ? pieces.flatMap((b) => [...b].map((x) => Uint8Array.of(x))) : pieces) {
    const pushed = reader.push(bytes);
    assert.equal(pushed.ok, true);
    if (pushed.ok) for (const item of pushed.items) out.push(...parser.feed(toSseEvent(item)));
  }
  reader.end();
  out.push(...parser.end());
  return out;
}

export interface StreamSummary {
  meta: string[];
  keepalives: number;
  text: Record<number, string>;
  reasoning: Record<number, string>;
  reasoningDone: { part: number; replay?: JsonValue; redacted?: boolean }[];
  tools: { part: number; id?: string; name: string; args: string; done: boolean }[];
  usage?: Usage;
  finish?: { stopReason: StopReason; raw: string };
  error?: ProviderErrorInfo;
  /** finish or error There were other incidents.*/
  trailing: number;
}

/** Collate the event into the full text of each widget, conveniently and packaged.meta.json It's...checks By article.*/
export function summarize(events: readonly ProviderStreamEvent[]): StreamSummary {
  const s: StreamSummary = { meta: [], keepalives: 0, text: {}, reasoning: {}, reasoningDone: [], tools: [], trailing: 0 };
  for (const e of events) {
    if (s.finish !== undefined || s.error !== undefined) s.trailing += 1;
    switch (e.t) {
      case 'meta': s.meta.push(e.providerResponseId ?? ''); break;
      case 'keepalive': s.keepalives += 1; break;
      case 'text': s.text[e.part] = (s.text[e.part] ?? '') + e.text; break;
      case 'reasoning': s.reasoning[e.part] = (s.reasoning[e.part] ?? '') + e.text; break;
      case 'reasoning_done': s.reasoningDone.push({ part: e.part, ...(e.replay === undefined ? {} : { replay: e.replay }), ...(e.redacted === undefined ? {} : { redacted: e.redacted }) }); break;
      case 'tool_start': s.tools.push({ part: e.part, ...(e.providerCallId === undefined ? {} : { id: e.providerCallId }), name: e.name, args: '', done: false }); break;
      case 'tool_args': { const t = s.tools.find((x) => x.part === e.part); if (t !== undefined) t.args += e.text; break; }
      case 'tool_done': { const t = s.tools.find((x) => x.part === e.part); if (t !== undefined) { t.done = true; if (e.fullArgs !== undefined) t.args = e.fullArgs; } break; }
      case 'usage': s.usage = e.usage; break;
      case 'finish': s.finish = { stopReason: e.stopReason, raw: e.raw }; break;
      case 'error': s.error = e.info; break;
    }
  }
  return s;
}

/** Let's go.HTTP Target: to write default compatible switches, with capabilities as a "all-support" group; overrides Overwrite Top Level Fields.*/
export function httpTarget(wireFormat: ProtocolId, overrides: { compat?: Partial<CompatFlags>; caps?: Partial<EffectiveCapabilities>; baseUrl?: string; modelId?: string } = {}): ResolvedTarget {
  const caps: EffectiveCapabilities = {
    contextWindow: 128_000, maxOutputTokens: 4096, input: { images: true }, tools: { supported: true, parallel: true, choice: true },
    reasoning: { supported: true, canTurnOff: true, efforts: ['low', 'high', 'max'], streams: 'full', replay: 'tool_turns' },
    params: { temperature: true, topP: true, stop: true }, caching: 'auto', streamUsage: true, sources: {}, ...overrides.caps,
  };
  return {
    providerId: 'acme', modelId: overrides.modelId ?? 'acme-flash', baseUrl: overrides.baseUrl ?? 'https://api.acme.example',
    compat: resolveCompat(wireFormat, overrides.compat), caps,
  };
}

/** The adaptor only looks at the message, tools and parameters; meta Use a fixed value (list not read).*/
export function testRequest(over: Partial<ModelRequest> = {}): ModelRequest {
  return {
    model: { providerId: 'acme', modelId: 'acme-flash' }, messages: [{ role: 'user', content: [{ type: 'text', text: '你好' }] }],
    meta: {
      purpose: 'test', scope: {}, actor: { kind: 'user' }, manifest: { hash: '0'.repeat(64), size: 2, mime: 'application/json' },
      includes: { instructions: [], messages: [], reports: [], notices: [] },
    },
    ...over,
  };
}
