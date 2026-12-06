// Inner Agent Provider (04 Section 10): Very thin, start Just turn it around and turn it over.AgentRun Consider SubAgentRun Turn it back.
// Each step follows the business cycle and the tool line of the product, so the process is visible, supports instructions, messages, immediately stop, take over, continue, and use all three floors.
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
