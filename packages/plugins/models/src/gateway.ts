// 模型接入的运行时一面（03 第 3.1 节 ModelGateway）：按配置把 ModelRef 解析成写法、地址、能力和超时，准备阶段的检查
// （缺密钥、缺容量、已停用、插件额度）不联网，其余交给 runCall。设置的一面在 admin.ts，两面共用一本 ModelBook。
import type {
  Clock, Contributed, EffectiveCapabilities, IdGenerator, Journal, ModelCallOutcome, ModelGateway, ModelProvider, ModelRequest, ModelSummary,
  PriceSource, ProviderCatalog, Random, ResolvedTarget, SecretRedactor, SecretStore,
} from '@product/contracts';
import type { ModelFailureKind, ModelRef, ModelTimeouts, ProviderConfig, ProviderConfiguredData } from '@product/protocol';
import { ModelBook } from './book.js';
import { runCall, type CallDeps, type Transport } from './call.js';
import { configCaps, resolveCompat, testedCaps } from './config.js';
import type { ImageConverter } from './images.js';
import { DEFAULT_RETRY_POLICY, NO_RETRY_POLICY, resolveTimeouts, type RetryPolicy } from './policy.js';
import { estimateInput } from './wire.js';

/** 不自带传输的写法经 HTTP 发（P1-22 接）；鉴权头在这里按配置加（03 第 3.2、9.4 节）。 */
export type HttpTransport = (provider: ModelProvider, cfg: ProviderConfig) => Transport;

export interface ModelsDeps {
  journal: Pick<Journal, 'append' | 'blobs' | 'read' | 'subscribe'>;
  clock: Clock;
  ids: IdGenerator;
  random: Random;
  secrets: SecretStore & SecretRedactor;
  /** 当前的写法、价格来源；用时再取（02 第 5.5 节）。 */
  providers(): readonly Contributed<ModelProvider>[];
  priceSources(): readonly Contributed<PriceSource>[];
  catalog: ProviderCatalog;
  /** 只在开发入口为真：允许保存 test.scripted 的配置（03 第 8.3 节末）。 */
  allowScripted: boolean;
  http?: HttpTransport;
  /** 03 第 2.1 节：图片转换（经 HelperClient img.convert）；没有时要改的图发不了。 */
  convert?: ImageConverter;
}

export interface Resolved {
  cfg: ProviderConfiguredData;
  model: ProviderConfig['models'][number];
  caps: EffectiveCapabilities;
  timeouts: ModelTimeouts;
  target: ResolvedTarget;
}

type Prepared = { ok: true; resolved: Resolved; transport: Transport; retry: RetryPolicy } | { ok: false; kind: ModelFailureKind; message: string };

export class GatewayCore implements ModelGateway {
  readonly deps: ModelsDeps;
  readonly book: ModelBook;

  constructor(deps: ModelsDeps, book: ModelBook) {
    this.deps = deps;
    this.book = book;
  }

  resolve(ref: ModelRef): Resolved | undefined {
    const cfg = this.book.providers.get(ref.providerId);
    const model = cfg?.models.find((m) => m.modelId === ref.modelId || (m.aliases ?? []).includes(ref.modelId));
    if (cfg === undefined || model === undefined) return undefined;
    const origin = cfg.origin;
    const entry = origin === 'custom' ? undefined : this.deps.catalog.providers.find((p) => p.id === origin.catalog);
    const entryModel = entry?.models.find((m) => m.modelId === model.modelId);
    const report = this.book.lastTest(cfg.providerId, model.modelId);
    const caps = configCaps(model, report === undefined ? undefined : testedCaps(report));
    const compat = resolveCompat(cfg.wireFormat, entry?.endpoints.find((e) => e.wireFormat === cfg.wireFormat)?.compat, cfg.compat);
    const timeouts = resolveTimeouts(cfg.kind, [model.timeouts, cfg.timeouts, entryModel?.timeouts, entry?.timeouts]);
    return { cfg, model, caps, timeouts, target: { providerId: cfg.providerId, modelId: model.modelId, baseUrl: cfg.baseUrl, compat, caps } };
  }

  /** 准备阶段（03 第 5.1 节状态图“准备 → 失败”，第 6.1 节）：都不联网，也不写事件。 */
  async prepare(req: ModelRequest): Promise<Prepared> {
    const resolved = this.resolve(req.model);
    if (resolved === undefined) return { ok: false, kind: 'not_found', message: `没有配置模型 ${req.model.providerId}/${req.model.modelId}` };
    const { cfg, model, caps } = resolved;
    if (!cfg.enabled || !model.enabled) return { ok: false, kind: 'config_incomplete', message: '这个模型或服务商已停用' };
    if (caps.contextWindow === null) return { ok: false, kind: 'config_incomplete', message: '模型配置不完整：缺上下文长度' };
    if (cfg.auth.scheme === 'oauth') return { ok: false, kind: 'config_incomplete', message: '首版不支持 OAuth 登录' };
    if (cfg.auth.scheme === 'api_key') {
      if (!this.deps.secrets.health().usable) return { ok: false, kind: 'missing_credentials', message: '密钥库无法解锁，请重新输入密钥' };
      const slot = cfg.auth.secretSlot;
      if (!(await this.deps.secrets.status(slot)).some((s) => s.slot === slot)) return { ok: false, kind: 'missing_credentials', message: '未配置密钥' };
    }
    // 03 第 3.3 节第 3 条：没有价格的调用算不进插件额度。费用计算（11.3 节）还没接，所以设了额度的调用一律不放行。
    if (req.meta.pluginLimit !== undefined) return { ok: false, kind: 'quota', message: '这个模型的费用算不进插件额度' };
    const provider = this.deps.providers().find((p) => p.impl.wireFormat === cfg.wireFormat)?.impl;
    if (provider === undefined) return { ok: false, kind: 'config_incomplete', message: `没有装 ${cfg.wireFormat} 这种写法` };
    const stream = provider.stream?.bind(provider);
    const transport = stream ?? this.deps.http?.(provider, cfg);
    if (transport === undefined) return { ok: false, kind: 'config_incomplete', message: `${cfg.wireFormat} 这种写法的网络传输还没接` };
    return { ok: true, resolved, transport, retry: req.meta.purpose === 'test' ? NO_RETRY_POLICY : { ...DEFAULT_RETRY_POLICY, ...cfg.retry } };
  }

  async call(req: ModelRequest, opts: Parameters<ModelGateway['call']>[1]): Promise<ModelCallOutcome> {
    const prepared = await this.prepare(req);
    if (!prepared.ok) {
      return { ok: false, failure: { callId: this.deps.ids.next('mdl'), kind: prepared.kind, stage: 'prepare', message: prepared.message, retryable: false, attempts: 0 } };
    }
    const { resolved } = prepared;
    const deps: CallDeps = {
      journal: this.deps.journal, clock: this.deps.clock, ids: this.deps.ids, random: this.deps.random, redactor: this.deps.secrets, retryPolicy: prepared.retry,
      ...(this.deps.convert === undefined ? {} : { convert: this.deps.convert }),
    };
    return runCall(deps, { transport: prepared.transport, wireFormat: resolved.cfg.wireFormat, target: resolved.target, timeouts: resolved.timeouts }, req, opts);
  }

  capabilities(ref: ModelRef): EffectiveCapabilities | null {
    return this.resolve(ref)?.caps ?? null;
  }

  estimateInputTokens(req: Pick<ModelRequest, 'model' | 'system' | 'messages' | 'tools'>): number {
    return estimateInput(req);
  }

  models(): ModelSummary[] {
    const locked = !this.deps.secrets.health().usable;
    const wires = new Set(this.deps.providers().map((p) => p.impl.wireFormat));
    return [...this.book.providers.values()].flatMap((cfg) => cfg.models.map((m): ModelSummary => {
      const problems: ModelSummary['problems'] = [];
      const caps = this.capabilities({ providerId: cfg.providerId, modelId: m.modelId });
      if ((caps?.contextWindow ?? null) === null) problems.push('no_context_window');
      if (cfg.auth.scheme === 'api_key' && !this.book.secretSlots.has(cfg.auth.secretSlot)) problems.push('no_credentials');
      if (!cfg.enabled || !m.enabled) problems.push('disabled');
      if (cfg.auth.scheme === 'api_key' && locked) problems.push('key_store_locked');
      if (!wires.has(cfg.wireFormat)) problems.push('wire_missing');
      return {
        ref: { providerId: cfg.providerId, modelId: m.modelId }, displayName: m.displayName, providerName: cfg.displayName, brand: cfg.brand,
        kind: cfg.kind, ready: problems.length === 0, problems, images: caps?.input.images ?? null,
      };
    }));
  }
}
