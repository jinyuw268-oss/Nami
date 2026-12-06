// 审批与权限的接口（05）。ActionCategory、ApprovalMode、PermissionCeiling 等嵌在事件数据里，在 protocol。
export type { ElementProbe } from './probe.js';
export type {
  ApprovalOutcome, ApprovalQueue, Decide, DispatchSignals, Interception, Judgement, PolicyAdmin, PolicyEngine, PolicyInput, PolicyVerdict,
  PolicyView,
} from './engine.js';
export type { PolicyError, PolicyErrorCode } from './errors.js';
export type { Reviewer } from './reviewer.js';
