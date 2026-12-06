// 协作编排（04b）：阶段 1 的单独交代，以内置插件担任位置 orchestrator。归 B（P1-18）。
export type { OrchestratorDeps, Provider } from './core.js';
export { OrchestratorFailure } from './errors.js';
export { createOrchestrator, type SoloOrchestrator } from './orchestrator.js';
export { BUILTIN_PROVIDER, createOrchestratorPlugin, ORCHESTRATOR_PLUGIN_ID } from './plugin.js';
