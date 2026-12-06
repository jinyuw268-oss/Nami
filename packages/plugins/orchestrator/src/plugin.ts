// 内置插件“协作编排”（02 第 5.1、5.4 节；04b）：担任位置 orchestrator。start 里登记，ready 后开始调度，
// recover 补本领域的结束事件（01 第 9.1 节第 4 步），stop 停下进行中的循环并补写中断。
import type { BuiltinPlugin, PluginContext } from '@product/contracts';
import type { Provider } from './core.js';
import { createOrchestrator, type SoloOrchestrator } from './orchestrator.js';

export const ORCHESTRATOR_PLUGIN_ID = 'builtin.orchestrator';
/** 内置子 Agent 提供者（04 第 10 节）的标识，与 agent.created.providerId 对应。 */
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
