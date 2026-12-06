// Set side of model access (03 Section 3.1)ModelAdmin: Change class approach only accepts desktop sessions (budget with one exception); write provider.*, usage.budget_set,
// usage.price_table_updated...inquiries for model lists, and search for the service HTTP No, I'm not. I'll see you three times.connection-test.ts (Section 10.1)
import type { CatalogProviderOffer, ConfigError, ConnectionTestCancelled, DiscoveredModel, ModelAdmin, ModelFailure, PriceTableFile } from '@product/contracts';
import { configFromCatalog } from './catalog.js';
import {
  budgetClearedDraft, budgetSetDraft, type ActorRef, type BlobRef, type BudgetInput, type ConnectionTestReport, type CoreEventType, type EventDraft,
  type ModelRef, type PayloadOf, type PriceEntry, type ProviderConfig, type ProviderId, type TaskId,
} from '@product/protocol';
import { ModelBook } from './book.js';
import { configHash, validateConfig } from './config.js';
import { runConnectionTest, sumUsage } from './connection-test.js';
import { GatewayCore, type ModelsDeps } from './gateway.js';

const MANUAL_SOURCE = 'manual';
/** 03 Section 8.7: Misform shape at rejection ConfigError interface returns void So throw this out and turn the interface to 400.*/
export class ConfigRejected extends Error {
  override readonly name = 'ConfigRejected';
  readonly errors: ConfigError[];

  constructor(errors: ConfigError[]) {
    super(errors.map((e) => e.message).join('；'));
    this.errors = errors;
  }
}

function requireDesktop(actor: ActorRef, what: string): void {
  if (actor.kind !== 'user' || actor.deviceId !== undefined) throw new Error(`${what}只接受桌面会话里你本人的操作（03 第 3.1 节，S-29）`);
}

function draft<T extends CoreEventType>(type: T, data: PayloadOf<T>, actor: ActorRef, blobs?: BlobRef[]): EventDraft<T> {
  return { type, provenance: 'observed', actor, scope: {}, data, ...(blobs === undefined ? {} : { blobs }) };
}

export class ModelService extends GatewayCore implements ModelAdmin {
  private async write(drafts: EventDraft[]): Promise<void> {
    for (const e of await this.deps.journal.append(drafts)) this.book.apply(e);
  }

  /** The same emptied default model when deleted or disabled (03 Section 8.7 "Contra".).*/
  private clearDefaultIf(gone: (ref: ModelRef) => boolean, actor: ActorRef): EventDraft[] {
    const ref = this.book.defaultModel;
    return ref !== null && gone(ref) ? [draft('provider.default_model_set', { modelRef: null }, actor)] : [];
  }

  async saveProvider(cfg: ProviderConfig, actor: ActorRef): Promise<{ ok: true; configHash: string } | { ok: false; errors: ConfigError[] }> {
    requireDesktop(actor, '保存服务商配置');
    const errors = validateConfig(cfg, { allowScripted: this.deps.allowScripted });
    if (errors.length > 0) return { ok: false, errors };
    const hash = configHash(cfg);
    const usable = (ref: ModelRef): boolean => cfg.enabled && cfg.models.some((m) => m.enabled && (m.modelId === ref.modelId || (m.aliases ?? []).includes(ref.modelId)));
    await this.write([
      draft('provider.configured', { ...cfg, configHash: hash }, actor),
      ...this.clearDefaultIf((ref) => ref.providerId === cfg.providerId && !usable(ref), actor),
    ]);
    return { ok: true, configHash: hash };
  }

  async removeProvider(providerId: ProviderId, actor: ActorRef): Promise<void> {
    requireDesktop(actor, '删除服务商');
    if (!this.book.providers.has(providerId)) return;
    await this.write([draft('provider.removed', { providerId }, actor), ...this.clearDefaultIf((ref) => ref.providerId === providerId, actor)]);
  }

  async discoverModels(providerId: ProviderId): Promise<DiscoveredModel[] | { error: ModelFailure }> {
    const cfg = this.book.providers.get(providerId);
    const provider = this.deps.providers().find((p) => p.impl.wireFormat === cfg?.wireFormat)?.impl;
    const message = cfg === undefined ? `没有配置服务商 ${providerId}` : provider?.discovery === undefined ? '这种写法没有模型列表接口' : '查询模型列表要联网，还没接';
    return { error: { callId: this.deps.ids.next('mdl'), kind: cfg === undefined ? 'not_found' : 'capability_missing', stage: 'prepare', message, retryable: false, attempts: 0 } };
  }

  /** Only the return address to the ring (03 Section 8.5); HTTP- Yeah, sure.P1-22 Pick up, there's nothing to find.*/
  async detectLocal(): Promise<{ catalogId: ProviderId; baseUrl: string; models: string[] }[]> {
    return [];
  }

  testConnection(ref: ModelRef, actor: ActorRef): Promise<ConnectionTestReport>;
  testConnection(ref: ModelRef, actor: ActorRef, opts: { signal: AbortSignal }): Promise<ConnectionTestReport | ConnectionTestCancelled>;
  async testConnection(ref: ModelRef, actor: ActorRef, opts?: { signal: AbortSignal }): Promise<ConnectionTestReport | ConnectionTestCancelled> {
    requireDesktop(actor, '连接测试');
    const signal = opts?.signal ?? new AbortController().signal;
    const resolved = this.resolve(ref);
    const at = this.deps.clock.now();
    const run = await runConnectionTest({
      call: (req) => this.call(req, { signal }),
      put: (bytes, mime) => this.deps.journal.blobs.put(bytes, mime),
      redact: (text) => this.deps.secrets.redact(text, 'journal').value,
      signal,
    }, ref, actor);
    if ('cancelled' in run) return run;
    const report: ConnectionTestReport = {
      providerId: ref.providerId, modelId: resolved?.model.modelId ?? ref.modelId, configHash: resolved?.cfg.configHash ?? '0'.repeat(64), at,
      usage: sumUsage(run.usages), cost: null, results: run.results,
    };
    await this.write([draft('provider.connection_tested', report, actor)]);
    return report;
  }

  async setManualPrices(entries: PriceEntry[], actor: ActorRef): Promise<void> {
    requireDesktop(actor, '手填价格');
    const now = this.deps.clock.now();
    await this.writePriceTable({ sourceId: MANUAL_SOURCE, version: `manual-${now}`, fetchedAt: now, entries }, actor);
  }

  async updatePrices(sourceId: string, actor: ActorRef): Promise<{ version: string; entries: number } | { error: string }> {
    requireDesktop(actor, '更新价格');
    const source = this.deps.priceSources().find((s) => s.impl.id === sourceId)?.impl;
    if (source === undefined) return { error: `没有价格来源 ${sourceId}` };
    if (source.fetchLatest === undefined) return { error: '这个价格来源不能在线更新' };
    let table: PriceTableFile;
    try {
      table = await source.fetchLatest(new AbortController().signal);
    } catch (error) {
      // Expected failure: failed price source networking, as it is (03 Section 11.4 ).Error The usual.
      if (!(error instanceof Error)) throw error;
      return { error: this.deps.secrets.redact(error.message, 'journal').value };
    }
    await this.writePriceTable(table, actor);
    return { version: table.version, entries: table.entries.length };
  }

  private async writePriceTable(table: PriceTableFile, actor: ActorRef): Promise<void> {
    const ref = await this.deps.journal.blobs.put(new TextEncoder().encode(JSON.stringify(table)), 'application/json');
    await this.write([draft('usage.price_table_updated', { source: table.sourceId, version: table.version, fetchedAt: table.fetchedAt, table: ref, entries: table.entries.length }, actor, [ref])]);
  }

  /** Section 3.1, 12: a number of mobile phones can also be set; "no ceiling" (art.null Only desktop sessions; canceling nothing when there is no budget.*/
  async setBudget(rootTaskId: TaskId, budget: BudgetInput | null, actor: ActorRef): Promise<void> {
    if (budget !== null) {
      if (actor.kind !== 'user') throw new Error('设置预算只接受你本人的操作（03 第 3.1 节）');
      await this.write([budgetSetDraft(rootTaskId, budget, actor)]);
      return;
    }
    requireDesktop(actor, '预算不设上限');
    const previous = this.book.budgets.get(rootTaskId);
    if (previous !== undefined) await this.write([budgetClearedDraft(rootTaskId, previous, actor)]);
  }

  async setDefaultModel(ref: ModelRef | null, actor: ActorRef): Promise<void> {
    requireDesktop(actor, '设置默认模型');
    let target: ModelRef | null = null;
    if (ref !== null) {
      const resolved = this.resolve(ref);
      const error: ConfigError | undefined = resolved === undefined ? { field: 'modelRef', code: 'invalid_id', message: '没有这个模型' }
        : !resolved.cfg.enabled || !resolved.model.enabled ? { field: 'modelRef', code: 'invalid_id', message: '这个模型已停用' }
          : resolved.caps.contextWindow === null ? { field: 'modelRef', code: 'capacity_required', message: '这个模型缺上下文长度' } : undefined;
      if (error !== undefined || resolved === undefined) throw new ConfigRejected(error === undefined ? [] : [error]);
      target = { providerId: resolved.cfg.providerId, modelId: resolved.model.modelId };   // I'm not sure if I'm a good friend.models () By title
    }
    const current = this.book.defaultModel;
    if (target === null ? current === null : current !== null && current.providerId === target.providerId && current.modelId === target.modelId) return;
    await this.write([draft('provider.default_model_set', { modelRef: target }, actor)]);
  }

  async catalogProviders(): Promise<CatalogProviderOffer[]> {
    const catalog = this.deps.catalog;
    return catalog.providers.map((entry): CatalogProviderOffer => {
      const template = configFromCatalog(catalog, entry);
      return {
        providerId: entry.id, displayName: entry.displayName, kind: entry.kind, brand: entry.brand, auth: entry.auth, keyHelpUrl: entry.keyHelpUrl,
        secretSlot: template.auth.scheme === 'api_key' ? template.auth.secretSlot : null,
        wireFormats: entry.endpoints.map((e) => e.wireFormat),
        configured: this.book.providers.has(entry.id),
        template,
        models: entry.models.map((m) => ({ modelId: m.modelId, displayName: m.displayName, images: m.caps.input?.images ?? null })),
      };
    });
  }
}

/** Read the configurations in the execution record and hand them over; stop Unsubscribed.*/
export async function createModels(deps: ModelsDeps): Promise<{ service: ModelService; stop: () => void }> {
  const { book, stop } = await ModelBook.load(deps.journal);
  return { service: new ModelService(deps, book), stop };
}
