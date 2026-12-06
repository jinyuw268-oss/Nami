// Body double.Agent Provider plugin entry: FakeSubAgentProvider Register at Extension subagent_provider Top (%1)04b I'm sorry 8 Section).
// Only for testing (11 § 3.3 2nd track): This file should not be in the package.
import type { BuiltinPlugin } from '@product/contracts';
import { markTestOnly } from '../accept/test-only.js';
import { FakeSubAgentProvider, type ProviderScript } from './fake-subagent.js';

markTestOnly('@@test-only@@/fake-subagent');

export const FAKE_SUBAGENT_PLUGIN = 'test.fake-subagent';

export interface FakeSubAgentPluginOptions {
  script: ProviderScript;
  id?: string;
}

/** orchestrator From ctx.points ('subagent_provider') Collecting the incumbent (id → impl). */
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
