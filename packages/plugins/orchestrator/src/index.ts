// Collaborative organization (A/AC.254/5/Add.1)04b: a separate presentation for Stage 1 with an internal plugin to be located orchestrator I'm going home.B (P1-18).
export type { OrchestratorDeps, Provider } from './core.js';
export { OrchestratorFailure } from './errors.js';
export { createOrchestrator, type SoloOrchestrator } from './orchestrator.js';
export { BUILTIN_PROVIDER, createOrchestratorPlugin, ORCHESTRATOR_PLUGIN_ID } from './plugin.js';
