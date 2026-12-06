// 协作编排的接口（04b 第 8、9、12、14 节）。PlanItem、PlanChange、AssignmentPurpose、StatusClaim、TeamSpec 等嵌在事件数据里，在 protocol。
export type { CollabPort, CollabResult, DeclaredOutput, PlanChangeInput } from './collab.js';
export type { AssignmentJob, SubAgentHost, SubAgentProvider, SubAgentProviderInfo, SubAgentRun } from './provider.js';
export type {
  CreateRootTaskInput, Orchestrator, OrchestratorError, TeamSource, TeamTemplate, TeamTemplateEntry, TriggerSource,
} from './orchestrator.js';
