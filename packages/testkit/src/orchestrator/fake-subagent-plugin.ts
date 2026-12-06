// 替身子 Agent 提供者插件入口：FakeSubAgentProvider 登记在扩展点 subagent_provider 上（04b 第 8 节）。
// 只给测试用（11 第 3.3 节第二道查法）：打包产物里不该出现这个文件。
import type { BuiltinPlugin } from '@product/contracts';
import { markTestOnly } from '../accept/test-only.js';
import { FakeSubAgentProvider, type ProviderScript } from './fake-subagent.js';

markTestOnly('@@test-only@@/fake-subagent');

export const FAKE_SUBAGENT_PLUGIN = 'test.fake-subagent';

export interface FakeSubAgentPluginOptions {
  script: ProviderScript;
  id?: string;
}

/** orchestrator 从 ctx.points('subagent_provider') 收集担任者（id → impl）。 */
export function fakeSubAgentPlugin(opts: FakeSubAgentPluginOptions): BuiltinPlugin & { readonly provider: () => FakeSubAgentProvider } {
  const provider = new FakeSubAgentProvider(opts.script, opts.id === undefined ? {} : { id: opts.id });
  return {
    manifest: {
      manifestVersion: 1,
      id: FAKE_SUBAGENT_PLUGIN,
      version: '0.1.0',
      name: '替身外部 Agent',
      description: '按脚本报告进展并交付的子 Agent 提供者，只给测试用',
      engines: { host: '^1.0', protocol: [1] },
      requires: [],
      contributes: [{ kind: 'point', point: 'subagent_provider', id: provider.id, version: 1, title: '替身外部 Agent' }],
      capabilities: [],
    },
    async start(ctx) {
      if (!ctx.provide('subagent_provider', provider, provider.id)) ctx.log.warn(`子 Agent 提供者 ${provider.id} 没登记上`);
    },
    provider: () => provider,
  };
}
