// @product/policy：操作归类、判定、审批队列、授权、权限上限、档位（00 第 4.1 节；05）。
export { decide } from './pure/decide.js';
export { clippedFields, effectiveCeiling } from './pure/ceiling.js';
export { createPolicyEngine, type BuiltinPolicyEngine } from './engine.js';
export type { PlanFacts, PolicyDeps } from './core.js';
export { PolicyError, type PolicyErrorCode } from './errors.js';
export type { ApprovalState, PolicyState, PolicyWorld, Tracked } from './state.js';
export { createPolicyPlugin, type PolicyPluginOptions } from './plugin.js';
