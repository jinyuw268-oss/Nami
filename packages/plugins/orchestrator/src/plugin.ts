// (b) The embedded plugin "Coordination" (02 Section 5.1, 5.4; 04b: Positions held orchestrator.start The blog is also available on Facebook.ready The government has been working on the issue of the police.
// recover The end of the field (01 Section 9.1 step 4), stop Stop the loop and close the writing.
import type { BuiltinPlugin, PluginContext } from '@product/contracts';
import type { Provider } from './core.js';
import { createOrchestrator, type SoloOrchestrator } from './orchestrator.js';

export const ORCHESTRATOR_PLUGIN_ID = 'builtin.orchestrator';
/** Inner Agent (d) the identification of the provider (Section 10), and agent.created.providerId Counterpart.*/
export const BUILTIN_PROVIDER = 'builtin';

function providersOf(ctx: PluginContext): Record<string, Provider> {
  const out: Record<string, Provider> = { [BUILTIN_PROVIDER]: ctx.slot('runtime') };
  for (const point of ctx.points('subagent_provider')) out[point.impl.id] = point.impl;
  return out;
}

export function createOrchestratorPlugin(): BuiltinPlugin {
  let orch: SoloOrchestrator | undefined;
  return {
    manifest: {
      manifestVersion: 1, id: ORCHESTRATOR_PLUGIN_ID, version: '0.1.0', name: '协作编排', description: '开工、调度、交付、停止与继续（阶段 1：单独交代）',
      engines: { host: '^1.0', protocol: [1] }, contributes: [{ kind: 'slot', slot: 'orchestrator', version: 1 }], capabilities: [],
    },
    start(ctx) {
      orch = createOrchestrator({
        journal: ctx.slot('journal'), clock: ctx.clock, ids: ctx.ids, log: ctx.log,
        providers: () => providersOf(ctx),
        models: () => ctx.slot('models').models(),
        abortApprovals: (sel, reason) => ctx.slot('policy').queue.abort(sel, reason),
        validateSites: (entries) => ctx.slot('policy').validateSites([...entries]),
        ceilingForNewAgent: (lead, root, layers) => ctx.slot('policy').ceilingForNewAgent(lead, root, layers),
      });
      ctx.provide('orchestrator', orch);
      return Promise.resolve();
    },
    recover() {
      return orch?.recoverDrafts() ?? Promise.resolve([]);
    },
    async ready() {
      await orch?.begin();
    },
    async stop() {
      await orch?.shutdown();
    },
  };
}
