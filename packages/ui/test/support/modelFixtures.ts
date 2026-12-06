// 设置里“模型”一页测试用的预置服务商和模型摘要：手写的字面量，形状照 protocol 的 CatalogProviderOffer、ModelSummary。
import type { ModelSummary } from '@product/protocol';
import type { Offer } from '../../src/app/ModelSettingsView.js';

export const TEMPLATE: Offer['template'] = {
  providerId: 'deepseek', displayName: 'DeepSeek', kind: 'cloud', enabled: true, origin: { catalog: 'deepseek', catalogVersion: '1' }, brand: 'deepseek',
  defaultAvatar: null, wireFormat: 'anthropic_messages', baseUrl: 'https://api.deepseek.com/anthropic', auth: { scheme: 'api_key', secretSlot: 'provider:deepseek' },
  compat: {}, models: [],
} as never;

export function offer(configured: boolean): Offer {
  return {
    providerId: 'deepseek', displayName: 'DeepSeek', kind: 'cloud', brand: 'deepseek', auth: 'api_key', keyHelpUrl: 'https://platform.deepseek.com/api_keys',
    secretSlot: 'provider:deepseek', wireFormats: ['anthropic_messages', 'openai_chat'], configured, template: TEMPLATE,
    models: [{ modelId: 'deepseek-flash', displayName: 'DeepSeek Flash', images: true }, { modelId: 'deepseek-v4-pro', displayName: 'DeepSeek V4 Pro', images: false }],
  };
}

export function summary(modelId: string, displayName: string, problems: string[] = [], images: boolean | null = true): ModelSummary {
  return {
    ref: { providerId: 'deepseek', modelId }, displayName, providerName: 'DeepSeek', brand: 'deepseek', kind: 'cloud', ready: problems.length === 0,
    problems: problems as ModelSummary['problems'], images,
  };
}
