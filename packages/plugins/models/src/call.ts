// 一次模型调用（03 第 5 章状态机与产生规则、第 6 章失败与重试）。计时只在这里，用注入的 Clock.sleep；写法适配器或自带传输的
// 实现（ScriptedModel）只交出 ProviderStreamEvent。HTTP 传输与鉴权头随 P1-22 的适配器接进来，形状同 Transport。
import type {
  AppendOptions, Clock, IdGenerator, Journal, ModelCallOutcome, ModelFailure, ModelRequest, ProviderErrorInfo, ProviderStreamEvent, Random,
  ResolvedTarget, SecretRedactor, WireManifest,
} from '@product/contracts';
import type {
  BlobRef, CoreEventType, EventDraft, ModelCallFailedData, ModelCallId, ModelFailureKind, ModelTimeouts, PayloadOf, ProtocolId, Seq, Usage,
} from '@product/protocol';
import { prepareImages, type ImageConverter } from './images.js';
import { DELTA_WINDOW_MS, Parts } from './parts.js';
import { DEFAULT_RETRY_POLICY, decideRetry, retryTimeouts, type RetryPolicy } from './policy.js';
import { redactRequest, sentParams, writeWireManifest } from './wire.js';

export const STALL_MS = 1_500;

export type Transport = (req: ModelRequest, target: ResolvedTarget, ctx: { signal: AbortSignal; clock: Clock }) => AsyncIterable<ProviderStreamEvent>;

export interface CallDeps {
  journal: Pick<Journal, 'append' | 'blobs'>;
  clock: Clock;
  ids: IdGenerator;
  random: Random;
  redactor: SecretRedactor;
  retryPolicy?: RetryPolicy;
  /** 03 第 2.1 节：图片转换；没有时要改的图按「发不了」处理。 */
  convert?: ImageConverter;
}

export interface CallRoute {
  transport: Transport;
  wireFormat: ProtocolId;
  target: ResolvedTarget;
  timeouts: ModelTimeouts;
}

type CallOpts = { signal: AbortSignal; guard?: AppendOptions<unknown>['guard'] };

const CANCEL_REASONS = ['stop', 'urgent_instruction', 'pause', 'takeover'] as const;
type CancelReason = (typeof CANCEL_REASONS)[number];
const NO_USAGE: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, quality: 'missing' };

/** 本产品在服务商没写 message 时补的句子，不能当成原话。 */
function composedByUs(message: string): boolean {
  return message === '流里来了错误' || message.startsWith('服务端没有生成完（') || /^服务返回 HTTP \d+$/.test(message);
}

/** 服务商在错误体或错误帧里写了话才有：已去掉密钥。只有状态码、错误码、本产品补的说明时没有。 */
function providerSaid(info: ProviderErrorInfo | undefined, redacted: string): string | undefined {
  if (info === undefined || (info.status === undefined && info.providerCode === undefined) || composedByUs(redacted)) return undefined;
  return redacted;
}

function cancelReasonOf(signal: AbortSignal): CancelReason | undefined {
  const reason: unknown = signal.reason;
  return CANCEL_REASONS.find((r) => r === reason);
}

function isGuardReject(error: unknown): boolean {
  return error instanceof Error && 'reason' in error && error.reason === 'guard';
}

interface Failed { kind: ModelFailureKind; stage: ModelCallFailedData['stage']; message: string; info?: ProviderErrorInfo; connectTimeout?: boolean }

/** 03 第 3.1 节 ModelGateway.call 的本体：不抛错（journal 写不进去除外），按 6.3 节自动重试。 */
export async function runCall(deps: CallDeps, route: CallRoute, req: ModelRequest, opts: CallOpts): Promise<ModelCallOutcome> {
  const policy = deps.retryPolicy ?? DEFAULT_RETRY_POLICY;
  const meta = req.meta;
  const firstId = deps.ids.next('mdl');
  const prepared = redactRequest(req, deps.redactor);
  const gate = sentParams(prepared.req, route.target.caps);
  if ('missing' in gate) return { ok: false, failure: { callId: firstId, kind: 'capability_missing', stage: 'prepare', message: gate.missing, retryable: false, attempts: 0 } };
  if (opts.signal.aborted) return { ok: false, failure: { callId: firstId, kind: 'cancelled', stage: 'prepare', message: '调用前已取消', retryable: false, attempts: 0 } };
  const imaged = await prepareImages({
    req: prepared.req, caps: route.target.caps, blobs: deps.journal.blobs, ...(deps.convert === undefined ? {} : { convert: deps.convert }),
  });
  const recounted = sentParams(imaged.req, route.target.caps);
  if ('missing' in recounted) return { ok: false, failure: { callId: firstId, kind: 'capability_missing', stage: 'prepare', message: recounted.missing, retryable: false, attempts: 0 } };
  const params = {
    sent: {
      ...recounted.sent,
      ...(imaged.fixes === undefined ? {} : { imageFixes: imaged.fixes }),
    },
  };

  let callId = firstId;
  let cause: Seq | undefined = meta.cause;
  let timeouts = route.timeouts;
  let retries = 0;
  let hadOutputEver = false;
  for (;;) {
    const attempt = retries + 1;
    const draft = <T extends CoreEventType>(type: T, data: PayloadOf<T>, blobs?: BlobRef[]): EventDraft<T> => ({
      type, provenance: 'observed', actor: meta.actor, scope: meta.scope, corr: callId,
      ...(cause === undefined ? {} : { cause }), data, ...(blobs === undefined ? {} : { blobs }),
    });
    const wire: WireManifest = { v: 1, model: req.model, wireFormat: route.wireFormat, params: params.sent, messages: [] };
    const wireRef = await writeWireManifest(deps.journal.blobs, imaged.req, wire);
    // sources 原样进事件正文。脱敏由执行记录的 journal 出口做，这里不先改 label。
    const started = draft('model.call_started', {
      callId, modelRef: req.model, wireFormat: route.wireFormat, purpose: meta.purpose,
      input: { manifest: meta.manifest, wire: wireRef.ref, includes: meta.includes, estInputTokens: wireRef.estInputTokens },
      redactions: prepared.redactions, attempt, ...(attempt > 1 ? { retryOf: firstId } : {}),
      ...(meta.sources !== undefined && meta.sources.length > 0 ? { sources: meta.sources.map((source) => ({ kind: source.kind, label: source.label })) } : {}),
      params: params.sent, timeouts, endpointHost: hostOf(route.target.baseUrl),
    }, [meta.manifest, wireRef.ref]);
    try {
      await deps.journal.append([started], opts.guard === undefined ? undefined : { guard: opts.guard });
    } catch (error) {
      // 预期失败：guard 前提不成立（03 第 5.3 节第 1 条）。别的写入失败照常抛出。
      if (!isGuardReject(error)) throw error;
      if (attempt === 1) return { ok: false, failure: { callId, kind: 'cancelled', stage: 'prepare', message: '前提不成立，没有发出', retryable: false, attempts: 0 } };
      const [abandoned] = await deps.journal.append([draft('model.retry_abandoned', { callId, reason: 'cancelled' })]);
      return { ok: false, failure: { callId, kind: 'cancelled', stage: 'prepare', message: '前提不成立，重试没有发出', retryable: false, attempts: attempt - 1, ...(abandoned === undefined ? {} : { failedSeq: abandoned.seq }) } };
    }

    const result = await streamOnce(deps, route, imaged.req, { callId, timeouts, signal: opts.signal, draft });
    hadOutputEver ||= result.hadOutput;
    if (result.ok) {
      const built = result.parts.build({
        stopReason: result.finish.stopReason, knownTools: new Set((req.tools ?? []).map((t) => t.name)), nextToolCallId: () => deps.ids.next('tcl'),
        replayOf: { wireFormat: route.wireFormat, providerId: req.model.providerId, modelId: req.model.modelId },
      });
      const usage = result.usage ?? NO_USAGE;
      const message = { role: 'assistant' as const, content: built.content };
      const response = await deps.journal.blobs.put(new TextEncoder().encode(JSON.stringify({
        v: 1, message, toolCalls: built.safeToolCalls, stopReason: result.finish.stopReason, providerStopReason: result.finish.raw,
        ...(result.responseId === undefined ? {} : { providerResponseId: result.responseId }), rawUsage: usage,
      })), 'application/json');
      const finished = draft('model.call_finished', {
        callId, stopReason: result.finish.stopReason, providerStopReason: result.finish.raw, usage, response, textLength: result.parts.textLength(),
        toolCalls: built.toolCalls.map(({ toolCallId, providerCallId, name, status }) => ({ toolCallId, providerCallId, name, status })),
      }, [response]);
      const written = await deps.journal.append([...result.deltas.map((d) => draft('model.output_delta', d)), finished, usageDraft(draft, callId, req, usage)]);
      const finishedSeq = written.find((e) => e.type === 'model.call_finished')?.seq ?? 0;
      return { ok: true, response: { callId, model: req.model, message, toolCalls: built.toolCalls, stopReason: result.finish.stopReason, usage, cost: null, attempts: attempt, finishedSeq } };
    }

    const failed = result.failed;
    const cancelReason = failed.kind === 'cancelled' ? cancelReasonOf(opts.signal) : undefined;
    const decision = failed.kind === 'cancelled' ? { retry: false as const, retryable: false }
      : decideRetry({ kind: failed.kind, retriesSoFar: retries, hadOutput: result.hadOutput, connectTimeout: failed.connectTimeout === true, ...(failed.info?.retryAfterMs === undefined ? {} : { retryAfterMs: failed.info.retryAfterMs }) }, policy, deps.random);
    const failData: ModelCallFailedData = {
      callId, stage: failed.stage, kind: failed.kind, message: deps.redactor.redact(failed.message, 'journal').value,
      retryable: decision.retry || decision.retryable, willRetry: decision.retry,
      ...(cancelReason === undefined ? {} : { cancelReason }),
      ...(failed.info?.status === undefined ? {} : { status: failed.info.status }),
      ...(failed.info?.providerCode === undefined ? {} : { providerCode: failed.info.providerCode }),
      ...(failed.info?.requestId === undefined ? {} : { requestId: failed.info.requestId }),
      ...(failed.info?.retryAfterMs === undefined ? {} : { retryAfterMs: failed.info.retryAfterMs }),
      ...(result.hadOutput ? { partial: { textLength: result.parts.textLength(), toolCallsStarted: result.parts.toolCallsStarted() } } : {}),
    };
    const batch: EventDraft[] = [...result.deltas.map((d) => draft('model.output_delta', d)), draft('model.call_failed', failData)];
    if (result.usage !== undefined || result.hadOutput) batch.push(usageDraft(draft, callId, req, result.usage ?? NO_USAGE));
    if (decision.retry) batch.push(draft('model.retry_scheduled', { callId, attempt: attempt + 1, delayMs: decision.delayMs, reason: failed.kind, retryAt: deps.clock.now() + decision.delayMs }));
    const written = await deps.journal.append(batch);
    const failedSeq = written.find((e) => e.type === 'model.call_failed')?.seq;
    const said = providerSaid(failed.info, failData.message);
    const failure: ModelFailure = {
      callId, kind: failed.kind, stage: failed.stage, message: failData.message, retryable: failData.retryable, attempts: attempt,
      ...(failed.info?.status === undefined ? {} : { status: failed.info.status }), ...(failedSeq === undefined ? {} : { failedSeq }),
      ...(said === undefined ? {} : { providerMessage: said }),
    };
    if (!decision.retry) return { ok: false, failure };

    try {
      await deps.clock.sleep(decision.delayMs, opts.signal);
    } catch (error) {
      // 预期失败：等重试时被取消（03 第 5.1 节）。只认 signal 已中止，别的照常抛出。
      if (!opts.signal.aborted) throw error;
      const [abandoned] = await deps.journal.append([draft('model.retry_abandoned', { callId, reason: 'cancelled' })]);
      return { ok: false, failure: { ...failure, kind: 'cancelled', retryable: false, ...(abandoned === undefined ? {} : { failedSeq: abandoned.seq }) } };
    }
    cause = written.find((e) => e.type === 'model.retry_scheduled')?.seq ?? cause;
    callId = deps.ids.next('mdl');
    timeouts = retryTimeouts(route.timeouts);
    retries += 1;
  }
}

function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).host || baseUrl;
  } catch (error) {
    // 预期失败：自带传输的写法（scripted://local 一类）地址不一定是合法的 URL，原样记。
    if (!(error instanceof TypeError)) throw error;
    return baseUrl;
  }
}

function usageDraft(draft: <T extends CoreEventType>(type: T, data: PayloadOf<T>) => EventDraft<T>, callId: ModelCallId, req: ModelRequest, usage: Usage): EventDraft<'usage.recorded'> {
  const { input, output, cacheRead, cacheWrite, reasoning } = usage;
  return draft('usage.recorded', {
    callId, ...(req.meta.scope.agentId === undefined ? {} : { agentId: req.meta.scope.agentId }),
    tokens: { input, output, cacheRead, cacheWrite, reasoning }, cost: null, modelRef: req.model, purpose: req.meta.purpose, quality: usage.quality,
    costMissing: usage.quality === 'missing' ? 'usage_missing' : 'no_price',
  });
}

type Attempt =
  | { ok: true; parts: Parts; deltas: PayloadOf<'model.output_delta'>[]; finish: { stopReason: PayloadOf<'model.call_finished'>['stopReason']; raw: string }; usage?: Usage; responseId?: string; hadOutput: boolean }
  | { ok: false; parts: Parts; deltas: PayloadOf<'model.output_delta'>[]; failed: Failed; usage?: Usage; hadOutput: boolean };

type Wake = { kind: 'event'; result: IteratorResult<ProviderStreamEvent> } | { kind: 'timer' } | { kind: 'abort' } | { kind: 'thrown'; error: unknown };

/** 一次尝试：从发出到结束或失败。片段在时间窗到点时直接写；结束、失败时剩下的交给调用方同一批写。 */
async function streamOnce(
  deps: CallDeps, route: CallRoute, req: ModelRequest,
  ctx: { callId: ModelCallId; timeouts: ModelTimeouts; signal: AbortSignal; draft: <T extends CoreEventType>(type: T, data: PayloadOf<T>) => EventDraft<T> },
): Promise<Attempt> {
  const { clock } = deps;
  const { timeouts } = ctx;
  const parts = new Parts(deps.redactor);
  const attemptCtl = new AbortController();
  const sentAt = clock.now();
  let lastByteAt = sentAt;
  let lastOutputAt = sentAt;
  let gotAny = false;
  let outputStarted = false;
  let stalled = false;
  let usage: Usage | undefined;
  let responseId: string | undefined;
  const iterator = route.transport(req, route.target, { signal: attemptCtl.signal, clock })[Symbol.asyncIterator]();
  let pending: Promise<Wake> | undefined;
  const abortWake = new Promise<Wake>((resolve) => {
    if (ctx.signal.aborted) resolve({ kind: 'abort' });
    else ctx.signal.addEventListener('abort', () => resolve({ kind: 'abort' }), { once: true });
  });

  const end = async (outcome: { finish?: { stopReason: PayloadOf<'model.call_finished'>['stopReason']; raw: string }; failed?: Failed }): Promise<Attempt> => {
    attemptCtl.abort();
    if (outcome.failed !== undefined) void iterator.return?.(); // 不等它收尾：传输自己看 attemptCtl.signal 断开
    parts.flushStreams(clock.now());
    const deltas = parts.takeWindow(ctx.callId);
    const base = { parts, deltas, hadOutput: outputStarted, ...(usage === undefined ? {} : { usage }) };
    if (outcome.finish !== undefined) return { ok: true, ...base, finish: outcome.finish, ...(responseId === undefined ? {} : { responseId }) };
    return { ok: false, ...base, failed: outcome.failed ?? { kind: 'protocol', stage: 'stream', message: '没有结束也没有失败' } };
  };

  for (;;) {
    const now = clock.now();
    const deadlines: [number, string][] = [[sentAt + timeouts.totalMs, 'total'], [lastByteAt + timeouts.noResponseMs, 'noResponse']];
    if (!outputStarted) deadlines.push([sentAt + timeouts.firstOutputMs, 'firstOutput']);
    if (!gotAny) deadlines.push([sentAt + timeouts.connectMs, 'connect']);
    if (parts.windowOpenedAt !== undefined) deadlines.push([parts.windowOpenedAt + DELTA_WINDOW_MS, 'window']);
    if (outputStarted && !stalled) deadlines.push([lastOutputAt + STALL_MS, 'stall']);
    const nextAt = Math.min(...deadlines.map(([at]) => at));

    pending ??= iterator.next().then((result): Wake => ({ kind: 'event', result }), (error: unknown): Wake => ({ kind: 'thrown', error }));
    const timerCtl = new AbortController();
    const timer = clock.sleep(Math.max(0, nextAt - now), timerCtl.signal).then((): Wake => ({ kind: 'timer' }), (error: unknown): Wake => {
      // 预期失败：拿到数据后取消了这次计时。别的错误照常抛出。
      if (!timerCtl.signal.aborted) throw error;
      return { kind: 'timer' };
    });
    const wake = await Promise.race([pending, timer, abortWake]);
    timerCtl.abort();

    if (wake.kind === 'abort') return end({ failed: { kind: 'cancelled', stage: gotAny ? 'stream' : 'connect', message: '调用被取消' } });
    if (wake.kind === 'thrown') {
      const message = wake.error instanceof Error ? wake.error.message : '传输出错';
      return end({ failed: { kind: 'network', stage: gotAny ? 'stream' : 'connect', message } });
    }
    if (wake.kind === 'timer') {
      const at = clock.now();
      const due = deadlines.filter(([when]) => when <= at).map(([, what]) => what);
      const timedOut = ['total', 'noResponse', 'firstOutput', 'connect'].find((what) => due.includes(what));
      if (timedOut !== undefined) {
        const waited = { total: timeouts.totalMs, noResponse: timeouts.noResponseMs, firstOutput: timeouts.firstOutputMs, connect: timeouts.connectMs }[timedOut] ?? 0;
        const label = { total: '总时长', noResponse: '无响应', firstOutput: '首段输出', connect: '连接' }[timedOut] ?? timedOut;
        return end({ failed: { kind: 'timeout', stage: gotAny ? 'stream' : 'connect', message: `${label}超时（已等 ${Math.round(waited / 1000)} 秒）`, connectTimeout: timedOut === 'connect' } });
      }
      if (due.includes('window')) {
        const deltas = parts.takeWindow(ctx.callId);
        if (deltas.length > 0) await deps.journal.append(deltas.map((d) => ctx.draft('model.output_delta', d)));
      }
      if (due.includes('stall') && !stalled) {
        stalled = true;
        await deps.journal.append([ctx.draft('model.output_stalled', { callId: ctx.callId, lastDataAt: lastOutputAt })]);
      }
      continue;
    }

    pending = undefined;
    if (wake.result.done === true) {
      return end({ failed: { kind: 'network', stage: gotAny ? 'stream' : 'connect', message: gotAny ? '流中途断开' : '连上后没有返回任何数据就断开' } });
    }
    const ev = wake.result.value;
    const at = clock.now();
    lastByteAt = at;
    if (ev.t === 'error') return end({ failed: { kind: ev.info.kind, stage: gotAny ? 'stream' : 'connect', message: ev.info.message, info: ev.info } });
    gotAny = true;
    if (ev.t === 'meta') {
      if (ev.providerResponseId !== undefined) responseId = ev.providerResponseId;
      continue;
    }
    if (ev.t === 'keepalive') continue;
    if (ev.t === 'usage') {
      usage = ev.usage;
      continue;
    }
    if (ev.t === 'finish') return end({ finish: { stopReason: ev.stopReason, raw: ev.raw } });
    if (ev.t === 'text' || ev.t === 'reasoning' || ev.t === 'tool_start' || ev.t === 'tool_args') {
      if (!outputStarted) {
        outputStarted = true;
        await deps.journal.append([ctx.draft('model.output_started', { callId: ctx.callId, latencyMs: at - sentAt })]);
      } else if (stalled) {
        stalled = false;
        await deps.journal.append([ctx.draft('model.output_resumed', { callId: ctx.callId })]);
      }
      lastOutputAt = at;
    }
    if (ev.t === 'text') parts.text(ev.part, 'text', ev.text, at);
    else if (ev.t === 'reasoning') parts.text(ev.part, 'reasoning', ev.text, at, ev.form);
    else if (ev.t === 'tool_start') parts.toolStart(ev.part, ev.name, ev.providerCallId);
    else if (ev.t === 'tool_args') parts.text(ev.part, 'tool_args', ev.text, at);
    else if (ev.t === 'tool_done') parts.toolDone(ev.part, ev.fullArgs);
    else parts.reasoningDone(ev.part, ev.replay, ev.redacted);
  }
}
