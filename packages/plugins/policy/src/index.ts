// @product/policy: Operational classification, determination, approval queue, authorization, maximum authority, slotting (Section 4.1; 05).
export { decide } from './pure/decide.js';
export { clippedFields, effectiveCeiling } from './pure/ceiling.js';
export { createPolicyEngine, type BuiltinPolicyEngine } from './engine.js';
export type { PlanFacts, PolicyDeps } from './core.js';
export { PolicyError, type PolicyErrorCode } from './errors.js';
export type { ApprovalState, PolicyState, PolicyWorld, Tracked } from './state.js';
export { createPolicyPlugin, type PolicyPluginOptions } from './plugin.js';
