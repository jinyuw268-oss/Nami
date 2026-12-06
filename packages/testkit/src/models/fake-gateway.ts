// Substitute access FakeModelGateway (03 Section 14; Plugin Identification test.fake-model: the whole "model access" position is replaced by it, and the other codes are unchanged.
// Answer the call.ModelScript Let's go.ScriptedModel; the event is written as a status chart in Section 5.1 of 03, but without combining the clip, without suspension, overtime, try again to fix the waiting for one second, up to two times.
// Set one side to write only to events, not verify.
import type {
  AppendOptions, CatalogProviderOffer, Clock, ConfigError, ConnectionTestCancelled, DiscoveredModel, EffectiveCapabilities, IdGenerator, Journal, ModelAdmin,
  ModelCallOutcome, ModelFailure, ModelGateway, ModelRequest, ModelSummary, RedactStream, SecretRedactor,
} from '@product/contracts';
import type {
  ActorRef, BlobRef, BudgetInput, ConnectionTestReport, CoreEventType, EventDraft, JsonValue, ModelCallId, ModelFailureKind, ModelRef, ParsedToolCall,
  PayloadOf, PriceEntry, ProviderConfig, ProviderId, Seq, StopReason, TaskId, Usage, UsageBudgetSetData,
} from '@product/protocol';
import { budgetClearedDraft, budgetSetDraft, json, parseJson } from '@product/protocol';
import { ScriptedModel, scriptedTarget, type ModelScript } from './scripted.js';

export const FAKE_MODEL_PLUGIN = 'test.fake-model';
const CANCEL_REASONS = ['stop', 'urgent_instruction', 'pause', 'takeover'] as const;
const RETRYABLE: readonly ModelFailureKind[] = ['network', 'overloaded', 'rate_limit'];
const MAX_RETRIES = 2;
const RETRY_DELAY_MS = 1_000;
const TIMEOUTS = { connectMs: 15_000, noResponseMs: 60_000, firstOutputMs: 600_000, totalMs: 3_600_000 };
const NO_USAGE: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, quality: 'missing' };
const ZERO_HASH = '0'.repeat(64);

export interface FakeModelGatewayOptions {
  journal: Pick<Journal, 'append' | 'blobs'>;
  clock: Clock;
  ids: IdGenerator;
  script: ModelScript;
  /** ModelRef.providerId;defaults fake. */
  providerId?: ProviderId;
  /** I'm not gonna write it in the original form.*/
  redactor?: SecretRedactor;
  /** These models are treated by the missing key: models () Indicators no_credentials, call Failed at the preparatory stage.*/
  missingCredentials?: readonly string[];
}

type Part = { channel: 'text' | 'reasoning' | 'tool_args'; text: string; safe: string; stream: RedactStream | undefined; tool?: { name: string; providerCallId: string } };

function bytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(value));
}

export class FakeModelGateway implements ModelGateway, ModelAdmin {
  readonly calls: ModelRequest[] = [];
  readonly #o: FakeModelGatewayOptions;
  readonly #model: ScriptedModel;
  readonly #providerId: ProviderId;
  readonly #budgets = new Map<TaskId, UsageBudgetSetData>();

  constructor(opts: FakeModelGatewayOptions) {
    this.#o = opts;
    this.#model = new ScriptedModel(opts.script);
    this.#providerId = opts.providerId ?? 'fake';
  }

  /** Scripts are their own faults (assets are not satisfied, used out), separately from failure of the tested code (Section 5.2, Article 4).*/
  get violations(): readonly string[] {
    return this.#model.violations;
  }

  ref(modelId: string): ModelRef {
    return { providerId: this.#providerId, modelId };
  }

  #known(ref: ModelRef): boolean {
    return ref.providerId === this.#providerId && Object.hasOwn(this.#o.script.models, ref.modelId);
  }

  capabilities(ref: ModelRef): EffectiveCapabilities | null {
    return this.#known(ref) ? scriptedTarget(this.#o.script, ref.modelId).caps : null;
  }

  estimateInputTokens(req: Pick<ModelRequest, 'model' | 'system' | 'messages' | 'tools'>): number {
    return Math.ceil(JSON.stringify([req.system ?? '', req.messages, req.tools ?? []]).length / 3);
  }

  models(): ModelSummary[] {
    return Object.keys(this.#o.script.models).map((modelId) => {
      const problems: ModelSummary['problems'] = this.#o.missingCredentials?.includes(modelId) === true ? ['no_credentials'] : [];
      return {
        ref: this.ref(modelId), displayName: modelId, providerName: '替身模型接入', brand: 'other', kind: 'other', ready: problems.length === 0, problems,
        images: this.#o.script.models[modelId]?.caps.images ?? null,
      };
    });
  }

  async call(req: ModelRequest, opts: { signal: AbortSignal; guard?: AppendOptions<unknown>['guard'] }): Promise<ModelCallOutcome> {
    this.calls.push(req);
    const prepare = (kind: ModelFailureKind, message: string): ModelCallOutcome => ({ ok: false, failure: { callId: this.#o.ids.next('mdl'), kind, stage: 'prepare', message, retryable: false, attempts: 0 } });
    if (!this.#known(req.model)) return prepare('not_found', `没有配置模型 ${req.model.providerId}/${req.model.modelId}`);
    if (this.#o.missingCredentials?.includes(req.model.modelId) === true) return prepare('missing_credentials', '未配置密钥');
    if (opts.signal.aborted) return prepare('cancelled', '调用前已取消');
    const target = { ...scriptedTarget(this.#o.script, req.model.modelId), providerId: this.#providerId };
    const firstId = this.#o.ids.next('mdl');
    let callId = firstId;
    let cause: Seq | undefined = req.meta.cause;
    for (let attempt = 1; ; attempt += 1) {
      const draft = <T extends CoreEventType>(type: T, data: PayloadOf<T>, blobs?: BlobRef[]): EventDraft<T> => ({
        type, provenance: 'observed', actor: req.meta.actor, scope: req.meta.scope, corr: callId, ...(cause === undefined ? {} : { cause }), data, ...(blobs === undefined ? {} : { blobs }),
      });
      const wire = await this.#o.journal.blobs.put(bytes({ v: 1, model: req.model, wireFormat: 'test.scripted', params: {}, messages: [] }), 'application/json');
      const started = draft('model.call_started', {
        callId, modelRef: req.model, wireFormat: 'test.scripted', purpose: req.meta.purpose,
        input: { manifest: req.meta.manifest, wire, includes: req.meta.includes, estInputTokens: this.estimateInputTokens(req) }, redactions: 0, attempt,
        ...(attempt > 1 ? { retryOf: firstId } : {}),
        ...(req.meta.sources !== undefined && req.meta.sources.length > 0 ? { sources: req.meta.sources.map((source) => ({ kind: source.kind, label: source.label })) } : {}),
        params: { maxOutputTokens: req.maxOutputTokens ?? target.caps.maxOutputTokens ?? 4_096, tools: req.tools?.length ?? 0, images: 0, dropped: [], unverified: [] },
        timeouts: TIMEOUTS, endpointHost: 'scripted://local',
      }, [req.meta.manifest, wire]);
      try {
        await this.#o.journal.append([started], attempt === 1 && opts.guard !== undefined ? { guard: opts.guard } : undefined);
      } catch (error) {
        // Expected failure: guard Failure to establish a condition (03 Section 3.1, Section 5.3 Article 1) and return with genuine access cancelled, stage prepare...and other failures to write are thrown out as usual.
        if (!(error instanceof Error && 'reason' in error && error.reason === 'guard')) throw error;
        return { ok: false, failure: { callId, kind: 'cancelled', stage: 'prepare', message: '前提不成立，没有发出', retryable: false, attempts: 0 } };
      }

      const result = await this.#attempt(req, target, callId, opts.signal, draft);
      if ('finish' in result) return { ok: true, response: await this.#finish(req, callId, attempt, result, draft) };
      const cancelled = result.kind === 'cancelled';
      const reason: unknown = opts.signal.reason;
      const cancelReason = cancelled ? CANCEL_REASONS.find((r) => r === reason) : undefined;
      const willRetry = !cancelled && RETRYABLE.includes(result.kind) && attempt <= MAX_RETRIES;
      const failData: PayloadOf<'model.call_failed'> = {
        callId, stage: result.hadOutput ? 'stream' : 'connect', kind: result.kind, message: this.#redact(result.message), retryable: willRetry || RETRYABLE.includes(result.kind), willRetry,
        ...(cancelReason === undefined ? {} : { cancelReason }),
      };
      const batch: EventDraft[] = [draft('model.call_failed', failData)];
      if (result.hadOutput) batch.push(this.#usage(draft, callId, req, NO_USAGE));
      if (willRetry) batch.push(draft('model.retry_scheduled', { callId, attempt: attempt + 1, delayMs: RETRY_DELAY_MS, reason: result.kind, retryAt: this.#o.clock.now() + RETRY_DELAY_MS }));
      const written = await this.#o.journal.append(batch);
      const failedSeq = written[0]?.seq;
      const failure: ModelFailure = { callId, kind: result.kind, stage: failData.stage, message: failData.message, retryable: failData.retryable, attempts: attempt, ...(failedSeq === undefined ? {} : { failedSeq }) };
      if (!willRetry) return { ok: false, failure };
      try {
        await this.#o.clock.sleep(RETRY_DELAY_MS, opts.signal);
      } catch (error) {
        // Expected failure: Canceled while retrying.signal Aborted. Other throws as usual.
        if (!opts.signal.aborted) throw error;
        await this.#o.journal.append([draft('model.retry_abandoned', { callId, reason: 'cancelled' })]);
        return { ok: false, failure: { ...failure, kind: 'cancelled', retryable: false } };
      }
      cause = written.at(-1)?.seq ?? cause;
      callId = this.#o.ids.next('mdl');
    }
  }

  #redact(text: string): string {
    return this.#o.redactor === undefined ? text : this.#o.redactor.redact(text, 'journal').value;
  }

  async #attempt(
    req: ModelRequest, target: ReturnType<typeof scriptedTarget>, callId: ModelCallId, signal: AbortSignal,
    draft: <T extends CoreEventType>(type: T, data: PayloadOf<T>) => EventDraft<T>,
  ): Promise<{ finish: StopReason; raw: string; parts: Map<number, Part>; usage: Usage | undefined } | { kind: ModelFailureKind; message: string; hadOutput: boolean }> {
    const parts = new Map<number, Part>();
    const sentAt = this.#o.clock.now();
    let usage: Usage | undefined;
    let hadOutput = false;
    const emit = async (index: number, channel: Part['channel'], chunk: string): Promise<void> => {
      const part = parts.get(index) ?? { channel, text: '', safe: '', stream: this.#o.redactor?.stream('journal') };
      parts.set(index, part);
      if (!hadOutput) {
        hadOutput = true;
        await this.#o.journal.append([draft('model.output_started', { callId, latencyMs: this.#o.clock.now() - sentAt })]);
      }
      part.text += chunk;
      const safe = part.stream === undefined ? chunk : part.stream.push(chunk);
      if (safe.length === 0) return;
      const at = this.#o.clock.now();
      await this.#o.journal.append([draft('model.output_delta', { callId, channel, part: index, offset: part.safe.length, text: { modelText: safe }, firstAt: at, lastAt: at })]);
      part.safe += safe;
    };
    try {
      for await (const ev of this.#model.stream(req, target, { signal, clock: this.#o.clock })) {
        if (signal.aborted) return { kind: 'cancelled', message: '调用被取消', hadOutput };
        if (ev.t === 'error') return { kind: ev.info.kind, message: ev.info.message, hadOutput };
        if (ev.t === 'usage') usage = ev.usage;
        else if (ev.t === 'text') await emit(ev.part, 'text', ev.text);
        else if (ev.t === 'reasoning') await emit(ev.part, 'reasoning', ev.text);
        else if (ev.t === 'tool_start') {
          parts.set(ev.part, { channel: 'tool_args', text: '', safe: '', stream: undefined, tool: { name: ev.name, providerCallId: ev.providerCallId ?? `call_${ev.part}` } });
        } else if (ev.t === 'tool_args') await emit(ev.part, 'tool_args', ev.text);
        else if (ev.t === 'finish') {
          // Control Body parts.ts It's...flushStreams: flush The tail is to be written in a piece and then included.safe..only add safe I'm not sure if I'm going to be able to do this.textLength And the complete response is this, and the total of the clips is still 0 (I-22).
          for (const [index, p] of [...parts].sort(([a], [b]) => a - b)) {
            if (p.stream === undefined) continue;
            const tail = p.stream.flush();
            if (tail.length === 0) continue;
            const at = this.#o.clock.now();
            await this.#o.journal.append([draft('model.output_delta', {
              callId, channel: p.channel, part: index, offset: p.safe.length, text: { modelText: tail }, firstAt: at, lastAt: at,
            })]);
            p.safe += tail;
          }
          return { finish: ev.stopReason, raw: ev.raw, parts, usage };
        }
      }
    } catch (error) {
      // Expected failure: when cancelled ScriptedModel♪ Waiting for ♪signal.reason Reject; no cancellation errors are cut, same as in the body.
      if (signal.aborted) return { kind: 'cancelled', message: '调用被取消', hadOutput };
      return { kind: 'network', message: error instanceof Error ? error.message : '传输出错', hadOutput };
    }
    return { kind: 'network', message: hadOutput ? '流中途断开' : '连上后没有返回任何数据就断开', hadOutput };
  }

  async #finish(
    req: ModelRequest, callId: ModelCallId, attempt: number, result: { finish: StopReason; raw: string; parts: Map<number, Part>; usage: Usage | undefined },
    draft: <T extends CoreEventType>(type: T, data: PayloadOf<T>, blobs?: BlobRef[]) => EventDraft<T>,
  ) {
    const usage = result.usage ?? NO_USAGE;
    const toolCalls: ParsedToolCall[] = [];
    const content: ModelRequest['messages'][number]['content'] = [];
    for (const [, p] of [...result.parts].sort(([a], [b]) => a - b)) {
      if (p.tool === undefined) {
        content.push(p.channel === 'text' ? { type: 'text', text: p.safe } : { type: 'reasoning', text: p.safe });
        continue;
      }
      const parsed = p.text.trim() === '' ? { ok: true as const, value: {} } : parseJson(p.text, json());
      const args: JsonValue | null = parsed.ok ? parsed.value : null;
      const toolCallId = this.#o.ids.next('tcl');
      const known = (req.tools ?? []).some((t) => t.name === p.tool?.name);
      const status: ParsedToolCall['status'] = args === null ? 'invalid_json' : typeof args !== 'object' || Array.isArray(args) ? 'not_object' : known ? 'ok' : 'unknown_tool';
      toolCalls.push({ toolCallId, providerCallId: p.tool.providerCallId, name: p.tool.name, argsText: p.text, args, status });
      content.push({ type: 'tool_call', toolCallId, providerCallId: p.tool.providerCallId, name: p.tool.name, args: args ?? {} });
    }
    const message = { role: 'assistant' as const, content };
    const response = await this.#o.journal.blobs.put(bytes({ v: 1, message, toolCalls, stopReason: result.finish, providerStopReason: result.raw, rawUsage: usage }), 'application/json');
    const textLength = [...result.parts.values()].reduce((n, p) => n + (p.channel === 'text' && p.tool === undefined ? p.safe.length : 0), 0);
    const written = await this.#o.journal.append([
      draft('model.call_finished', {
        callId, stopReason: result.finish, providerStopReason: result.raw, usage, response, textLength,
        toolCalls: toolCalls.map(({ toolCallId, providerCallId, name, status }) => ({ toolCallId, providerCallId, name, status })),
      }, [response]),
      this.#usage(draft, callId, req, usage),
    ]);
    return { callId, model: req.model, message, toolCalls, stopReason: result.finish, usage, cost: null, attempts: attempt, finishedSeq: written[0]?.seq ?? 0 };
  }

  #usage(draft: <T extends CoreEventType>(type: T, data: PayloadOf<T>) => EventDraft<T>, callId: ModelCallId, req: ModelRequest, usage: Usage): EventDraft<'usage.recorded'> {
    const { input, output, cacheRead, cacheWrite, reasoning } = usage;
    return draft('usage.recorded', {
      callId, ...(req.meta.scope.agentId === undefined ? {} : { agentId: req.meta.scope.agentId }), tokens: { input, output, cacheRead, cacheWrite, reasoning },
      cost: null, modelRef: req.model, purpose: req.meta.purpose, quality: usage.quality, costMissing: usage.quality === 'missing' ? 'usage_missing' : 'no_price',
    });
  }

  // _ Set side: write events only _

  async #write<T extends CoreEventType>(type: T, data: PayloadOf<T>, actor: ActorRef, blobs?: BlobRef[]): Promise<void> {
    await this.#o.journal.append([{ type, provenance: 'observed', actor, scope: {}, data, ...(blobs === undefined ? {} : { blobs }) }]);
  }

  async saveProvider(cfg: ProviderConfig, actor: ActorRef): Promise<{ ok: true; configHash: string } | { ok: false; errors: ConfigError[] }> {
    await this.#write('provider.configured', { ...cfg, configHash: ZERO_HASH }, actor);
    return { ok: true, configHash: ZERO_HASH };
  }

  async removeProvider(providerId: ProviderId, actor: ActorRef): Promise<void> {
    await this.#write('provider.removed', { providerId }, actor);
  }

  async discoverModels(): Promise<DiscoveredModel[] | { error: ModelFailure }> {
    return Object.keys(this.#o.script.models).map((modelId) => ({ modelId, caps: {} }));
  }

  async detectLocal(): Promise<{ catalogId: ProviderId; baseUrl: string; models: string[] }[]> {
    return [];
  }

  testConnection(ref: ModelRef, actor: ActorRef): Promise<ConnectionTestReport>;
  testConnection(ref: ModelRef, actor: ActorRef, opts: { signal: AbortSignal }): Promise<ConnectionTestReport | ConnectionTestCancelled>;
  /** The double doesn't call, just looks at the signal at the beginning.*/
  async testConnection(ref: ModelRef, actor: ActorRef, opts?: { signal: AbortSignal }): Promise<ConnectionTestReport | ConnectionTestCancelled> {
    if (opts?.signal.aborted === true) return { cancelled: true };
    const skipped = { outcome: 'skipped' as const, callIds: [] };
    const report: ConnectionTestReport = {
      providerId: ref.providerId, modelId: ref.modelId, configHash: ZERO_HASH, at: this.#o.clock.now(), usage: NO_USAGE, cost: null,
      results: { stream: this.#known(ref) ? { outcome: 'pass', callIds: [] } : { outcome: 'error', callIds: [], failure: 'not_found' }, tools: skipped, images: skipped },
    };
    await this.#write('provider.connection_tested', report, actor);
    return report;
  }

  async setManualPrices(entries: PriceEntry[], actor: ActorRef): Promise<void> {
    const now = this.#o.clock.now();
    const table = await this.#o.journal.blobs.put(bytes({ sourceId: 'manual', version: `manual-${now}`, fetchedAt: now, entries }), 'application/json');
    await this.#write('usage.price_table_updated', { source: 'manual', version: `manual-${now}`, fetchedAt: now, table, entries: entries.length }, actor, [table]);
  }

  async updatePrices(sourceId: string): Promise<{ version: string; entries: number } | { error: string }> {
    return { error: `替身没有价格来源 ${sourceId}` };
  }

  /** Cancel the double's part of the story.*/
  async setBudget(rootTaskId: TaskId, budget: BudgetInput | null, actor: ActorRef): Promise<void> {
    if (budget !== null) {
      const { data } = budgetSetDraft(rootTaskId, budget, actor);
      this.#budgets.set(rootTaskId, data);
      await this.#write('usage.budget_set', data, actor);
      return;
    }
    const previous = this.#budgets.get(rootTaskId);
    if (previous === undefined) return;
    this.#budgets.delete(rootTaskId);
    await this.#write('usage.budget_set', budgetClearedDraft(rootTaskId, previous, actor).data, actor);
  }

  async setDefaultModel(ref: ModelRef | null, actor: ActorRef): Promise<void> {
    await this.#write('provider.default_model_set', { modelRef: ref }, actor);
  }

  /** The double has no internal catalogue.*/
  async catalogProviders(): Promise<CatalogProviderOffer[]> {
    return [];
  }
}
