// 服务商配置（03 第 7.2、7.4、8.3 节）：能力四层逐项合成、兼容开关默认值、保存前的校验与 configHash。纯函数。
import { createHash } from 'node:crypto';
import type { ConfigError, EffectiveCapabilities } from '@product/contracts';
import {
  canonicalJson, providerId as providerIdSchema, type CompatFlags, type ConnectionTestReport, type ModelCapabilities, type ProtocolId,
  type ProviderConfig,
} from '@product/protocol';

export type CapsSource = 'user' | 'tested' | 'discovered' | 'catalog';
export interface CapsLayer { source: CapsSource; caps: Partial<ModelCapabilities> | undefined }

/** 逐项合成：层按从高到低给；null、空数组算未知，往下一层找（03 第 7.2 节）。 */
export function mergeCaps(layers: readonly CapsLayer[]): EffectiveCapabilities {
  const sources: EffectiveCapabilities['sources'] = {};
  const pick = <T>(key: string, get: (c: Partial<ModelCapabilities>) => T | null | undefined, fallback: T): T => {
    for (const layer of layers) {
      const value = layer.caps === undefined ? undefined : get(layer.caps);
      if (value === undefined || value === null || (Array.isArray(value) && value.length === 0)) continue;
      sources[key] = layer.source;
      return value;
    }
    sources[key] = 'unknown';
    return fallback;
  };
  const imageTypes = pick<ModelCapabilities['input']['imageTypes']>('input.imageTypes', (c) => c.input?.imageTypes, undefined);
  const defaultEffort = pick<ModelCapabilities['reasoning']['defaultEffort']>('reasoning.defaultEffort', (c) => c.reasoning?.defaultEffort, undefined);
  return {
    contextWindow: pick<number | null>('contextWindow', (c) => c.contextWindow, null),
    maxInputTokens: pick<number | null>('maxInputTokens', (c) => c.maxInputTokens, null),
    maxOutputTokens: pick<number | null>('maxOutputTokens', (c) => c.maxOutputTokens, null),
    input: {
      images: pick<boolean | null>('input.images', (c) => c.input?.images, null),
      ...(imageTypes === undefined ? {} : { imageTypes }),
      maxImageEdgePx: pick<number | null>('input.maxImageEdgePx', (c) => c.input?.maxImageEdgePx, null),
      maxImageBytes: pick<number | null>('input.maxImageBytes', (c) => c.input?.maxImageBytes, null),
    },
    tools: {
      supported: pick<boolean | null>('tools.supported', (c) => c.tools?.supported, null),
      parallel: pick<boolean | null>('tools.parallel', (c) => c.tools?.parallel, null),
      choice: pick<boolean | null>('tools.choice', (c) => c.tools?.choice, null),
    },
    reasoning: {
      supported: pick<boolean | null>('reasoning.supported', (c) => c.reasoning?.supported, null),
      canTurnOff: pick<boolean | null>('reasoning.canTurnOff', (c) => c.reasoning?.canTurnOff, null),
      efforts: pick<ModelCapabilities['reasoning']['efforts']>('reasoning.efforts', (c) => c.reasoning?.efforts, []),
      ...(defaultEffort === undefined ? {} : { defaultEffort }),
      streams: pick<ModelCapabilities['reasoning']['streams']>('reasoning.streams', (c) => c.reasoning?.streams, null),
      replay: pick<ModelCapabilities['reasoning']['replay']>('reasoning.replay', (c) => c.reasoning?.replay, null),
    },
    params: {
      temperature: pick<boolean | null>('params.temperature', (c) => c.params?.temperature, null),
      topP: pick<boolean | null>('params.topP', (c) => c.params?.topP, null),
      stop: pick<boolean | null>('params.stop', (c) => c.params?.stop, null),
    },
    caching: pick<ModelCapabilities['caching']>('caching', (c) => c.caching, null),
    streamUsage: pick<boolean | null>('streamUsage', (c) => c.streamUsage, null),
    sources,
  };
}

/** 实测层只有它测得到的几项（03 第 7.2 节）；跳过、出错的项不算。流式用量按这次的用量是否完整报了。 */
export function testedCaps(report: ConnectionTestReport): Partial<ModelCapabilities> {
  const verdict = (r: ConnectionTestReport['results']['tools']): boolean | null => (r.outcome === 'pass' ? true : r.outcome === 'fail' ? false : null);
  return {
    tools: { supported: verdict(report.results.tools), parallel: null, choice: null },
    input: { images: verdict(report.results.images) },
    streamUsage: report.results.stream.outcome === 'pass' ? report.usage.quality === 'reported' : null,
  };
}

const BASE_COMPAT: CompatFlags = {
  authHeader: 'bearer', systemRole: 'system', maxTokensField: 'max_tokens', sendToolChoice: true, parallelToolCalls: 'omit',
  streamUsage: true, reasoningField: 'none', anthropicVersion: null, cacheBreakpoints: false, includeEncryptedReasoning: false,
  extraHeaders: {}, extraBody: {}, recordRaw: false,
};

/** 03 第 7.4 节只给了开关表，没给每种写法的默认值；Anthropic 的鉴权头按协议调研 1.A（暂定），版本头的默认值照 03 第 4.1 节。 */
export function defaultCompat(wireFormat: ProtocolId): CompatFlags {
  if (wireFormat === 'anthropic_messages') return { ...BASE_COMPAT, authHeader: 'x-api-key', anthropicVersion: '2026-10-21' };
  return { ...BASE_COMPAT };
}

/** 写法默认 < 目录接口的默认 < 配置里与目录不同的项。 */
export function resolveCompat(wireFormat: ProtocolId, ...layers: readonly (Partial<CompatFlags> | undefined)[]): CompatFlags {
  return Object.assign(defaultCompat(wireFormat), ...layers.filter((l) => l !== undefined));
}

const FORBIDDEN_HEADERS = ['authorization', 'x-api-key', 'cookie'];
const RESERVED_BODY = ['model', 'messages', 'input', 'tools', 'stream'];
export const SCRIPTED_URL = 'scripted://local';

/** 配置里一个模型合成后的能力（实测层由调用方另给）。 */
export function configCaps(model: ProviderConfig['models'][number], tested?: Partial<ModelCapabilities>): EffectiveCapabilities {
  const { at: _at, ...discovered } = model.caps.discovered ?? { at: 0 };
  return mergeCaps([
    { source: 'user', caps: model.caps.user }, { source: 'tested', caps: tested },
    { source: 'discovered', caps: model.caps.discovered === undefined ? undefined : discovered }, { source: 'catalog', caps: model.caps.catalog },
  ]);
}

/** 保存前的校验（03 第 3.1、7.2、7.4、8.3 节）。allowScripted 只在开发入口为真（8.3 节末）。 */
export function validateConfig(cfg: ProviderConfig, opts: { allowScripted: boolean }): ConfigError[] {
  const errors: ConfigError[] = [];
  if (!providerIdSchema.check(cfg.providerId).ok) errors.push({ field: 'providerId', code: 'invalid_id', message: '标识只能是小写字母开头的 2 至 40 个小写字母、数字、短横线' });
  const scripted = cfg.wireFormat === 'test.scripted';
  if (scripted ? !(opts.allowScripted && cfg.baseUrl === SCRIPTED_URL) : !/^https?:\/\/[^/\s]+/.test(cfg.baseUrl)) {
    errors.push({ field: 'baseUrl', code: 'invalid_url', message: scripted ? '测试用配置只在开发入口可用，地址是 scripted://local' : '地址要以 http:// 或 https:// 开头' });
  }
  const seen = new Set<string>();
  cfg.models.forEach((m, i) => {
    for (const name of [m.modelId, ...(m.aliases ?? [])]) {
      if (seen.has(name)) errors.push({ field: `models[${i}].modelId`, code: 'duplicate_id', message: `模型标识或别名 ${name} 重复` });
      seen.add(name);
    }
    if (m.enabled && configCaps(m).contextWindow === null) errors.push({ field: `models[${i}].caps.contextWindow`, code: 'capacity_required', message: `${m.modelId} 还没有上下文长度，请填写或从服务商查询` });
  });
  for (const key of Object.keys(cfg.compat.extraHeaders ?? {})) {
    if (FORBIDDEN_HEADERS.includes(key.toLowerCase())) errors.push({ field: `compat.extraHeaders.${key}`, code: 'invalid_compat', message: `附加请求头不能有 ${key}` });
  }
  for (const key of Object.keys(cfg.compat.extraBody ?? {})) {
    if (RESERVED_BODY.includes(key)) errors.push({ field: `compat.extraBody.${key}`, code: 'invalid_compat', message: `附加请求体不能覆盖 ${key}` });
  }
  return errors;
}

/**
 * 03 第 8.3 节只说“规范化后的摘要，判断实测是否仍有效”；7.2 节说地址、写法、兼容开关变了实测才失效，所以只摘这几项
 * 加鉴权方式（暂定）：改显示名、能力、超时不让实测作废。规范化用 RFC 8785，摘要是 SHA-256 小写十六进制。
 */
export function configHash(cfg: ProviderConfig): string {
  const canonical = canonicalJson({ wireFormat: cfg.wireFormat, baseUrl: cfg.baseUrl, compat: cfg.compat, auth: cfg.auth });
  if (!canonical.ok) throw new Error(`配置里有不能规范化的值：${canonical.issues.map((i) => i.path).join('、')}`);
  return createHash('sha256').update(canonical.value).digest('hex');
}
