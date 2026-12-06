// 子 Agent 提供者替身分区（阶段 2 P2-11；11 第 5.4 节）。
export {
  FakeSubAgentProvider, loadProviderScript,
  type FakeSubAgentOptions, type ProviderJob, type ProviderScript, type ProviderStep,
} from './fake-subagent.js';
export { FAKE_SUBAGENT_PLUGIN, fakeSubAgentPlugin, type FakeSubAgentPluginOptions } from './fake-subagent-plugin.js';
