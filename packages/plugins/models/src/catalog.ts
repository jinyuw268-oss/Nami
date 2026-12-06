// 服务商目录（03 第 8.1、8.6 节）：随产品发布的数据文件 catalog/providers.json，只随版本更新，不在运行时下载。
// 打成单文件后没有 catalog/ 目录，所以读的是编进代码的那份（catalog-data.ts，由 catalog/embed.mjs 生成）。
// 这里只管读、核对和从条目抄出一份配置。
import type { CatalogProvider, ProviderCatalog, WireFormat } from '@product/contracts';
import {
  array, integer, json, literal, object, oneOf, optional, packId, parseJson, partialModelTimeouts, priceEntry, providerConfig,
  providerId, string, union, type CompatFlags, type JsonValue, type ModelCapabilities, type ProviderConfig,
  type SecretSlot,
} from '@product/protocol';
import { BUNDLED_CATALOG } from './catalog-data.js';

const WIRE_FORMATS: readonly WireFormat[] = ['openai_chat', 'openai_responses', 'anthropic_messages'];
const nonEmpty = string({ minLength: 1 });

// 能力、兼容开关先按 json 收，再借 protocol 的 ProviderConfig 格式逐项核对（那两个局部格式没有单独转出）。
const rawProvider = object({
  id: providerId, displayName: nonEmpty, kind: oneOf(['cloud', 'local', 'other']), brand: nonEmpty, defaultAvatar: packId, keyHelpUrl: string(),
  endpoints: array(object({ wireFormat: oneOf(WIRE_FORMATS), baseUrl: string({ pattern: /^https?:\/\/[^/\s]+/ }), recommended: optional(literal(true)), compat: optional(json()) })),
  auth: oneOf(['api_key', 'none', 'optional_key']), discovery: union(literal(true), literal(false)), timeouts: optional(partialModelTimeouts),
  models: array(object({ modelId: nonEmpty, displayName: nonEmpty, aliases: optional(array(nonEmpty)), caps: json(), timeouts: optional(partialModelTimeouts) })),
  errorRules: optional(array(object({ kind: oneOf(['context_overflow', 'refused', 'quota']), status: optional(integer({ min: 100, max: 599 })), code: optional(nonEmpty), messageIncludes: optional(nonEmpty) }))),
  priceKeys: optional(object({ models_dev: optional(nonEmpty), litellm: optional(nonEmpty) })),
  priceHints: optional(array(priceEntry)),   // 价格条目的校验只留 protocol 的一份（weekdays 1 至 7，1 = 周一）
  docs: object({ api: optional(nonEmpty), pricing: optional(nonEmpty), models: optional(nonEmpty) }), notes: array(string()),
  // basis：docs 是照官方文档抄的，tested 是跑过真实接口测试（T5a）核对过的。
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

/** 从目录条目抄出一份配置（03 第 8.3 节）：显示名、品牌、形象从条目来，能力放进 caps.catalog，兼容开关只存与目录不同的项（这里为空）。 */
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
