// 内置子 Agent 提供者（04 第 10 节）：很薄，start 直接交给做事循环，把 AgentRun 当作 SubAgentRun 交回。
// 每一步都经本产品的做事循环和工具管线，所以过程全可见，支持指示、消息、立即停止、接管、继续，能用全部三层。
import type { AgentRuntime, SubAgentProvider } from '@product/contracts';

export function builtinSubAgentProvider(runtime: AgentRuntime): SubAgentProvider {
  return {
    id: 'builtin',
    info: {
      displayName: '本产品的 Agent',
      visibility: 'full',
      supports: { instructions: true, messages: true, stop: 'immediate', takeover: true, resume: true },
      layers: ['fs', 'browser', 'desktop'],
    },
    start: (job, host) => runtime.start(job, host),
  };
}
