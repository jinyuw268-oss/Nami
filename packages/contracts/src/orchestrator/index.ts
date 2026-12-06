// Collaborative interface (ACP)04b Sections 8, 9, 12, 14)PlanItem, PlanChange, AssignmentPurpose, StatusClaim, TeamSpec And then we'll be embedded in the event data.protocol.
export type { CollabPort, CollabResult, DeclaredOutput, PlanChangeInput } from './collab.js';
export type { AssignmentJob, SubAgentHost, SubAgentProvider, SubAgentProviderInfo, SubAgentRun } from './provider.js';
export type {
  CreateRootTaskInput, Orchestrator, OrchestratorError, TeamSource, TeamTemplate, TeamTemplateEntry, TriggerSource,
} from './orchestrator.js';
