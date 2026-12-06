// Catalogue of service providers (03 Section 8.1, 8.6): data files published with products catalog/providers.json, only updates with version, not downloads while running.
// Not since the file was filed.catalog/The directory, so it's the coded one.catalog-data.ts by catalog/embed.mjs- I'm not a fan of the.
// Just read, check and copy a profile from the entry.
import type { CatalogProvider, ProviderCatalog, WireFormat } from '@product/contracts';
import {
  array, integer, json, literal, object, oneOf, optional, packId, parseJson, partialModelTimeouts, priceEntry, providerConfig,
  providerId, string, union, type CompatFlags, type JsonValue, type ModelCapabilities, type ProviderConfig,
  type SecretSlot,
} from '@product/protocol';
import { BUNDLED_CATALOG } from './catalog-data.js';

const WIRE_FORMATS: readonly WireFormat[] = ['openai_chat', 'openai_responses', 'anthropic_messages'];
const nonEmpty = string({ minLength: 1 });

// Capability. Compatible switches.json I'll take it. I'll borrow it.protocol It's...ProviderConfig Format-by-line reconciliation (the two local formats are not separately transferred).
const rawProvider = object({
  id: providerId, displayName: nonEmpty, kind: oneOf(['cloud', 'local', 'other']), brand: nonEmpty, defaultAvatar: packId, keyHelpUrl: string(),
  endpoints: array(object({ wireFormat: oneOf(WIRE_FORMATS), baseUrl: string({ pattern: /^https?:\/\/[^/\s]+/ }), recommended: optional(literal(true)), compat: optional(json()) })),
  auth: oneOf(['api_key', 'none', 'optional_key']), discovery: union(literal(true), literal(false)), timeouts: optional(partialModelTimeouts),
  models: array(object({ modelId: nonEmpty, displayName: nonEmpty, aliases: optional(array(nonEmpty)), caps: json(), timeouts: optional(partialModelTimeouts) })),
  errorRules: optional(array(object({ kind: oneOf(['context_overflow', 'refused', 'quota']), status: optional(integer({ min: 100, max: 599 })), code: optional(nonEmpty), messageIncludes: optional(nonEmpty) }))),
  priceKeys: optional(object({ models_dev: optional(nonEmpty), litellm: optional(nonEmpty) })),
  priceHints: optional(array(priceEntry)),   // Only check for price entry protocol One of the two.weekdays 1 to 7, 1 = Monday)
  docs: object({ api: optional(nonEmpty), pricing: optional(nonEmpty), models: optional(nonEmpty) }), notes: array(string()),
  // basis: docs The blogger says that the government is not a party to the law.tested It's a run-through of real interface tests.T5a I checked.
  verified: union(literal('unverified'), object({ at: nonEmpty, refs: array(nonEmpty), basis: oneOf(['docs', 'tested']) })),
});
const catalogFile = object({ catalogVersion: nonEmpty, checkedAt: nonEmpty, providers: array(rawProvider) });

type Checked<T> = { ok: true; value: T } | { ok: false; problems: string[] };

function viaConfig(id: string, compat: JsonValue | undefined, caps: JsonValue[]): Checked<{ compat: Partial<CompatFlags>; caps: Partial<ModelCapabilities>[] }> {
  const probe = providerConfig.check({
    providerId: id, displayName: id, kind: 'other', enabled: true, origin: 'custom', brand: id, defaultAvatar: null, wireFormat: 'openai_chat',
    baseUrl: 'https://catalog.invalid', auth: { scheme: 'none' }, compat: compat ?? {},
    models: caps.map((c, i) => ({ modelId: `m${i}`, displayName: `m${i}`, enabled: true, caps: { catalog: c } })),
  });
  if (!probe.ok) return { ok: false, problems: probe.issues.map((i) => `${id}：${i.path} ${i.message}`) };
  return { ok: true, value: { compat: probe.value.compat, caps: probe.value.models.map((m) => m.caps.catalog ?? {}) } };
}

export function parseCatalog(text: string): Checked<ProviderCatalog> {
  const checked = parseJson(text, catalogFile);
  if (!checked.ok) return { ok: false, problems: checked.issues.map((i) => `${i.path || '（根）'}：${i.message}`) };
  const problems: string[] = [];
  const seen = new Set<string>();
  const providers: CatalogProvider[] = [];
  for (const p of checked.value.providers) {
    if (seen.has(p.id)) problems.push(`服务商 ${p.id} 重复`);
    seen.add(p.id);
    if (p.endpoints.length === 0) problems.push(`服务商 ${p.id} 没有接口`);
    const caps = viaConfig(p.id, undefined, p.models.map((m) => m.caps));
    const endpoints = p.endpoints.map((e) => ({ e, compat: viaConfig(p.id, e.compat, []) }));
    if (!caps.ok) problems.push(...caps.problems);
    for (const { compat } of endpoints) if (!compat.ok) problems.push(...compat.problems);
    if (!caps.ok) continue;
    providers.push({
      ...p,
      endpoints: endpoints.map(({ e, compat }) => ({
        wireFormat: e.wireFormat, baseUrl: e.baseUrl, ...(e.recommended === undefined ? {} : { recommended: e.recommended }),
        ...(e.compat === undefined || !compat.ok ? {} : { compat: compat.value.compat }),
      })),
      models: p.models.map((m, i) => ({ ...m, caps: caps.value.caps[i] ?? {} })),
    });
  }
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, value: { catalogVersion: checked.value.catalogVersion, checkedAt: checked.value.checkedAt, providers } };
}

export function loadBundledCatalog(): ProviderCatalog {
  const parsed = parseCatalog(JSON.stringify(BUNDLED_CATALOG));
  if (!parsed.ok) throw new Error(`随产品附带的服务商目录不合格式：${parsed.problems.join('；')}`);
  return parsed.value;
}

/** Copy a configuration from the directory entry (03 Section 8.3): display name, brand name, image from entry, ability to enter caps.catalog, the compatible switch only contains entries that are different from the directory.*/
export function configFromCatalog(
  catalog: ProviderCatalog, entry: CatalogProvider, opts: { wireFormat?: WireFormat; secretSlot?: SecretSlot; modelIds?: string[] } = {},
): ProviderConfig {
  const endpoint = entry.endpoints.find((e) => e.wireFormat === opts.wireFormat) ?? entry.endpoints.find((e) => e.recommended === true) ?? entry.endpoints[0];
  if (endpoint === undefined) throw new Error(`服务商 ${entry.id} 没有接口`);
  const auth: ProviderConfig['auth'] = opts.secretSlot !== undefined ? { scheme: 'api_key', secretSlot: opts.secretSlot }
    : entry.auth === 'api_key' ? { scheme: 'api_key', secretSlot: `provider:${entry.id}` } : { scheme: 'none' };
  return {
    providerId: entry.id, displayName: entry.displayName, kind: entry.kind, enabled: true,
    origin: { catalog: entry.id, catalogVersion: catalog.catalogVersion }, brand: entry.brand, defaultAvatar: entry.defaultAvatar,
    wireFormat: endpoint.wireFormat, baseUrl: endpoint.baseUrl, auth, compat: {},
    models: entry.models.filter((m) => opts.modelIds === undefined || opts.modelIds.includes(m.modelId)).map((m) => ({
      modelId: m.modelId, displayName: m.displayName, ...(m.aliases === undefined ? {} : { aliases: m.aliases }), enabled: true, caps: { catalog: m.caps },
    })),
  };
}
