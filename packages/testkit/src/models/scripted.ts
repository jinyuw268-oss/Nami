// Script-based false model ScriptedModel (03 Section 14; script format and rotation rules see section 5.1, 5.2): One is achieved only stream ()ModelProvider,
// Writing Identification test.scripted Time from caller Clock;retrying (same)ModelRequest One more time) Don't move the sign. Take the next one.attempts.
import type { EffectiveCapabilities, ModelProvider, ModelRequest, ProviderStreamEvent, ResolvedTarget } from '@product/contracts';
import type { CompatFlags, EpochMs, JsonValue, ModelFailureKind, ProviderConfig, StopReason, Usage } from '@product/protocol';

export interface ModelScript {
  format: 1; name: string;
  clock: { startAt: EpochMs };
  ids: { seed: number };
  prices?: Record<string, { inputPerMTokMicros: number; outputPerMTokMicros: number }>;
  models: Record<string, ScriptedModelDef>;
}
export interface ScriptedModelDef {
  caps: { contextWindow: number; maxOutput: number; tools: boolean; images: boolean; reasoning?: boolean };
  turns: ScriptedTurn[];
  onExhausted?: 'error' | 'repeat_last';
}
export interface ScriptedTurn { id: string; when?: RequestMatcher; expect?: RequestAssertion[]; attempts?: ScriptedAttempt[]; reply?: ScriptedReply }
export interface ScriptedReply {
  text?: string; reasoning?: string; toolCalls?: { name: string; args: JsonValue }[];
  usage?: { input: number; output: number }; stop?: StopReason;
  pace?: { firstByteMs?: number; chunkChars?: number; gapMs?: number };
}
export type ScriptedAttempt =
  | { fail: { status: number; body?: string; retryAfterMs?: number; afterMs?: number } }
  | { connect: 'refuse' | 'reset' | 'hang'; afterMs?: number }
  | { stream: ScriptedEvent[] };
export type ScriptedEvent = { gapMs?: number } & (
  | { text: string } | { reasoning: string; form?: 'full' | 'summary' }
  | { tool: { name: string; args: JsonValue; id?: string }; split?: number }
  | { toolRaw: { name: string; argsText: string } }
  | { keepalive: true } | { usage: { input: number; output: number; cacheRead?: number; reasoning?: number } }
  | { finish: StopReason }
  | { error: { kind: ModelFailureKind; message: string; retryAfterMs?: number } }
  | { drop: true } | { hang: true });
export type RequestMatcher = { lastToolResult: { ok: boolean; contains?: string } } | { lastUserContains: string }
  | { userContains: string } | { includesInstruction: true } | { callIndex: number } | { purpose: 'plan' | 'step' | 'summary' | 'test' };
export type RequestAssertion = { messageContains: string; role?: 'user' | 'assistant' | 'tool' } | { systemContains: string }
  | { toolsInclude: string[] } | { hasImage: boolean } | { includesInstructions: 'any' | number };

/** Scripts are their own fault: claims are unsatisfactory, scripts are exhausted, tool parameters are not defined... separate from failure of the detected code (11, section 5.2, article 4).*/
export class ScriptViolation extends Error {
  override readonly name = 'ScriptViolation';
}

const DEFAULT_GAP = 40;
const DEFAULT_PACE = { firstByteMs: 200, chunkChars: 24, gapMs: 40 };

function kindForStatus(status: number): ModelFailureKind {
  if (status === 429) return 'rate_limit';
  if (status === 401 || status === 403) return 'auth';
  if (status === 402) return 'quota';
  if (status === 404) return 'not_found';
  if ([400, 409, 413, 422].includes(status)) return 'invalid_request';
  if ([500, 502, 503, 504, 529].includes(status)) return 'overloaded';
  return 'http';
}

function textOf(req: ModelRequest, role: 'user' | 'assistant' | 'tool' | undefined): string {
  return req.messages.filter((m) => role === undefined || m.role === role).flatMap((m) => m.content.flatMap((p) => {
    if (p.type === 'text') return [p.text];
    if (p.type === 'tool_result') return p.content.flatMap((c) => (c.type === 'text' ? [c.text] : []));
    return [];
  })).join('\n');
}

function lastToolResult(req: ModelRequest): { ok: boolean; text: string } | undefined {
  for (let i = req.messages.length - 1; i >= 0; i -= 1) {
    for (const p of req.messages[i]?.content ?? []) {
      if (p.type === 'tool_result') return { ok: !p.isError, text: p.content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join('\n') };
    }
  }
  return undefined;
}

function matches(m: RequestMatcher, req: ModelRequest, callIndex: number): boolean {
  if ('callIndex' in m) return m.callIndex === callIndex;
  if ('purpose' in m) return req.meta.purpose === m.purpose;
  if ('includesInstruction' in m) return req.meta.includes.instructions.length > 0;
  if ('lastUserContains' in m) {
    const users = req.messages.filter((x) => x.role === 'user');
    const last = users[users.length - 1];
    return last !== undefined && textOf({ ...req, messages: [last] }, 'user').includes(m.lastUserContains);
  }
  if ('userContains' in m) return textOf(req, 'user').includes(m.userContains);
  const r = lastToolResult(req);
  return r !== undefined && r.ok === m.lastToolResult.ok && (m.lastToolResult.contains === undefined || r.text.includes(m.lastToolResult.contains));
}

function violated(a: RequestAssertion, req: ModelRequest): string | undefined {
  if ('messageContains' in a) return textOf(req, a.role).includes(a.messageContains) ? undefined : `请求里没有“${a.messageContains}”`;
  if ('systemContains' in a) return (req.system ?? '').includes(a.systemContains) ? undefined : `系统提示里没有“${a.systemContains}”`;
  if ('toolsInclude' in a) {
    const names = new Set((req.tools ?? []).map((t) => t.name));
    const missing = a.toolsInclude.filter((n) => !names.has(n));
    return missing.length === 0 ? undefined : `工具里没有 ${missing.join('、')}`;
  }
  if ('hasImage' in a) {
    const has = req.messages.some((m) => m.content.some((p) => p.type === 'image'));
    return has === a.hasImage ? undefined : (a.hasImage ? '请求里没有图片' : '请求里不该有图片');
  }
  const n = req.meta.includes.instructions.length;
  return (a.includesInstructions === 'any' ? n > 0 : n === a.includesInstructions) ? undefined : `纳入的指示有 ${n} 条`;
}

/** Just check.required With Top Layer type: object (11) Minimum practice in Article 5.2 5, provisional.*/
function argsProblem(req: ModelRequest, name: string, args: JsonValue): string | undefined {
  const def = (req.tools ?? []).find((t) => t.name === name);
  if (def === undefined) return `请求里没有工具 ${name}`;
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return `工具 ${name} 的参数应为对象`;
  const required = def.inputSchema.required;
  const keys = Array.isArray(required) ? required.filter((k): k is string => typeof k === 'string') : [];
  const missing = keys.filter((k) => !Object.hasOwn(args, k));
  return missing.length === 0 ? undefined : `工具 ${name} 缺参数 ${missing.join('、')}`;
}

function chunks(text: string, size: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out;
}

function expandReply(r: ScriptedReply): ScriptedEvent[] {
  const pace = { ...DEFAULT_PACE, ...r.pace };
  const out: ScriptedEvent[] = [];
  const gap = (): number => (out.length === 0 ? pace.firstByteMs : pace.gapMs);
  if (r.reasoning !== undefined) for (const c of chunks(r.reasoning, pace.chunkChars)) out.push({ reasoning: c, gapMs: gap() });
  if (r.text !== undefined) for (const c of chunks(r.text, pace.chunkChars)) out.push({ text: c, gapMs: gap() });
  for (const call of r.toolCalls ?? []) out.push({ tool: call, gapMs: gap() });
  if (r.usage !== undefined) out.push({ usage: r.usage, gapMs: 0 });
  out.push({ finish: r.stop ?? ((r.toolCalls ?? []).length > 0 ? 'tool_calls' : 'end'), gapMs: 0 });
  return out;
}

/** Target for model access: fixed by service provider scripted Address scripted://local (11 Section 5.2, Article 1). 12*/
export function scriptedTarget(script: ModelScript, modelId: string): ResolvedTarget {
  const def = script.models[modelId];
  if (def === undefined) throw new ScriptViolation(`脚本 ${script.name} 里没有模型 ${modelId}`);
  const reasoning = def.caps.reasoning === true;
  const caps: EffectiveCapabilities = {
    contextWindow: def.caps.contextWindow, maxOutputTokens: def.caps.maxOutput,
    input: { images: def.caps.images }, tools: { supported: def.caps.tools, parallel: def.caps.tools, choice: def.caps.tools },
    reasoning: { supported: reasoning, canTurnOff: reasoning, efforts: [], streams: reasoning ? 'full' : 'none', replay: 'never' },
    params: { temperature: true, topP: true, stop: true }, caching: 'none', streamUsage: true, sources: {},
  };
  const compat: CompatFlags = {
    authHeader: 'bearer', systemRole: 'system', maxTokensField: 'max_tokens', sendToolChoice: true, parallelToolCalls: 'omit',
    streamUsage: true, reasoningField: 'none', anthropicVersion: null, cacheBreakpoints: false, includeEncryptedReasoning: false,
    extraHeaders: {}, extraBody: {}, recordRaw: false,
  };
  return { providerId: 'scripted', modelId, baseUrl: 'scripted://local', compat, caps };
}

/** 03 Test configuration at the end of section 8.3: test.scripted Address scripted://local, do not use keys; capacity in caps.catalog. */
export function scriptedConfig(script: ModelScript, providerId = 'scripted'): ProviderConfig {
  return {
    providerId, displayName: `脚本 ${script.name}`, kind: 'other', enabled: true, origin: 'custom', brand: 'other', defaultAvatar: null,
    wireFormat: 'test.scripted', baseUrl: 'scripted://local', auth: { scheme: 'none' }, compat: {},
    models: Object.keys(script.models).map((modelId) => {
      const t = scriptedTarget(script, modelId).caps;
      return {
        modelId, displayName: modelId, enabled: true,
        caps: { catalog: { contextWindow: t.contextWindow, maxOutputTokens: t.maxOutputTokens, input: t.input, tools: t.tools, reasoning: t.reasoning, params: t.params, caching: t.caching, streamUsage: t.streamUsage } },
      };
    }),
  };
}

export class ScriptedModel implements ModelProvider {
  readonly wireFormat = 'test.scripted' as const;
  readonly displayName = '脚本化假模型';
  readonly violations: string[] = [];
  readonly #script: ModelScript;
  readonly #cursors = new Map<string, { next: number; calls: number }>();
  readonly #seen = new WeakMap<ModelRequest, { turn: ScriptedTurn; attempt: number }>();

  constructor(script: ModelScript) {
    this.#script = script;
  }

  #violate(message: string): never {
    this.violations.push(message);
    throw new ScriptViolation(message);
  }

  #pick(req: ModelRequest, modelId: string): { turn: ScriptedTurn; attempt: number } {
    const seen = this.#seen.get(req);
    if (seen !== undefined) {
      seen.attempt += 1;
      return seen;
    }
    const def = this.#script.models[modelId] ?? this.#violate(`脚本 ${this.#script.name} 里没有模型 ${modelId}`);
    const key = `${modelId}\0${req.meta.scope.agentId ?? ''}`;
    const cursor = this.#cursors.get(key) ?? { next: 0, calls: 0 };
    this.#cursors.set(key, cursor);
    cursor.calls += 1;
    let index = def.turns.findIndex((t, i) => i >= cursor.next && (t.when === undefined || matches(t.when, req, cursor.calls)));
    if (index === -1) {
      if (def.onExhausted !== 'repeat_last' || def.turns.length === 0) {
        this.#violate(`脚本 ${this.#script.name} 的 ${modelId} 用完了：${req.meta.scope.agentId ?? '无 Agent'} 的第 ${cursor.calls} 次调用`);
      }
      index = def.turns.length - 1;
    } else cursor.next = index + 1;
    const turn = def.turns[index] ?? this.#violate('脚本里没有这一轮');
    for (const a of turn.expect ?? []) {
      const problem = violated(a, req);
      if (problem !== undefined) this.#violate(`第 ${turn.id} 轮的断言不满足：${problem}`);
    }
    const picked = { turn, attempt: 1 };
    this.#seen.set(req, picked);
    return picked;
  }

  async *stream(req: ModelRequest, target: ResolvedTarget, ctx: { signal: AbortSignal; clock: { sleep(ms: number, signal: AbortSignal): Promise<void> } }): AsyncIterable<ProviderStreamEvent> {
    const { turn, attempt } = this.#pick(req, target.modelId);
    const attempts: ScriptedAttempt[] = turn.attempts ?? (turn.reply === undefined ? [] : [{ stream: expandReply(turn.reply) }]);
    const plan = attempts[Math.min(attempt, attempts.length) - 1] ?? this.#violate(`第 ${turn.id} 轮既没有 reply 也没有 attempts`);
    const sleep = (ms: number): Promise<void> => ctx.clock.sleep(ms, ctx.signal);
    const hang = (): Promise<never> => new Promise((_, reject) => {
      ctx.signal.addEventListener('abort', () => reject(ctx.signal.reason), { once: true });
    });
    if ('fail' in plan) {
      await sleep(plan.fail.afterMs ?? 0);
      const f = plan.fail;
      yield { t: 'error', info: { kind: kindForStatus(f.status), status: f.status, message: f.body ?? `HTTP ${f.status}`, ...(f.retryAfterMs === undefined ? {} : { retryAfterMs: f.retryAfterMs }) } };
      return;
    }
    if ('connect' in plan) {
      await sleep(plan.afterMs ?? 0);
      if (plan.connect === 'hang') await hang();
      yield { t: 'error', info: { kind: 'network', message: plan.connect === 'refuse' ? '连不上' : '连上就断开' } };
      return;
    }
    // The wrong one is reported before the first data is sent: HTTP The script server is going back to 500, not half-disconnected.
    for (const ev of plan.stream) {
      const problem = 'tool' in ev ? argsProblem(req, ev.tool.name, ev.tool.args) : undefined;
      if (problem !== undefined) this.#violate(`第 ${turn.id} 轮：${problem}`);
    }
    let part = -1;
    let last: 'text' | 'reasoning' | undefined;
    for (const ev of plan.stream) {
      await sleep(ev.gapMs ?? DEFAULT_GAP);
      if ('text' in ev || 'reasoning' in ev) {
        const kind = 'text' in ev ? 'text' : 'reasoning';
        if (last !== kind) part += 1;
        last = kind;
        yield 'text' in ev ? { t: 'text', part, text: ev.text } : { t: 'reasoning', part, text: ev.reasoning, form: ev.form ?? 'full' };
        continue;
      }
      last = undefined;
      if ('tool' in ev) {
        part += 1;
        yield { t: 'tool_start', part, name: ev.tool.name, providerCallId: ev.tool.id ?? `call_${turn.id}_${part}` };
        const text = JSON.stringify(ev.tool.args);
        for (const c of chunks(text, Math.max(1, Math.ceil(text.length / Math.max(1, ev.split ?? 1))))) yield { t: 'tool_args', part, text: c };
        yield { t: 'tool_done', part };
      } else if ('toolRaw' in ev) {
        part += 1;
        yield { t: 'tool_start', part, name: ev.toolRaw.name, providerCallId: `call_${turn.id}_${part}` };
        yield { t: 'tool_args', part, text: ev.toolRaw.argsText };
        yield { t: 'tool_done', part };
      } else if ('keepalive' in ev) yield { t: 'keepalive' };
      else if ('usage' in ev) {
        const u = ev.usage;
        const usage: Usage = { input: u.input, output: u.output, cacheRead: u.cacheRead ?? 0, cacheWrite: 0, reasoning: u.reasoning ?? 0, quality: 'reported' };
        yield { t: 'usage', usage };
      } else if ('finish' in ev) {
        yield { t: 'finish', stopReason: ev.finish, raw: ev.finish };
        return;
      } else if ('error' in ev) {
        yield { t: 'error', info: { kind: ev.error.kind, message: ev.error.message, ...(ev.error.retryAfterMs === undefined ? {} : { retryAfterMs: ev.error.retryAfterMs }) } };
        return;
      } else if ('drop' in ev) return;
      else await hang();
    }
    yield { t: 'finish', stopReason: 'end', raw: 'end' };
  }
}
