// @product/projection: Debits the state and display of the activity, and records the events on which it is based (Section 4.1; 01 Section 7, in the scene function)src/scene/,07 D-02).
export * from './tracked.js';
export { basisViolations, sameValue } from './basis.js';
export * from './projection.js';
export * from './world.js';
export * from './snapshot.js';
export { buildEvidence } from './evidence.js';
export { inboxItems, type InboxItem } from './scene/inbox.js';
export type { TaskState, TaskStatus, RootStatus, RootInfo, PauseReason, Tasks } from './rules/tasks.js';
export type { PlanRevision, PlanState, PlanStatus, Plans } from './rules/plans.js';
export { handoffFromStillBusy, type HandoffState, type Handoffs } from './rules/handoffs.js';
export type { StatusClaimState, StatusClaims } from './rules/status-claims.js';
export type { AssignmentState, AssignmentStatus, Assignments } from './rules/assignments.js';
export type { AgentState, AgentWait, Agents } from './rules/agents.js';
export type { ToolCallState, ToolCallStatus, ToolCalls } from './rules/tool-calls.js';
export { latestCallSources, latestModelCall, type ModelCallFailure, type ModelCallState, type ModelCallStatus, type ModelCalls } from './rules/model-calls.js';
export {
  deriveDisplay, type AgentDisplay, type ConnectionView, type DeriveDisplay, type DisplayActivity, type DisplayState,
} from './display-activity.js';
export type { MessageState, MessageStatus, Messages } from './rules/messages.js';
export {
  instructionsForAgent, instructionsForRoot, instructionsForTask, unseenInstructions,
  type InstructionKind, type InstructionState, type Instructions,
} from './rules/instructions.js';
export { utcDay, type BudgetState, type PluginUsage, type UsageState, type UsageTokens, type UsageTotals } from './rules/usage.js';
export { commandSandboxSettings, type CommandSandboxSettings, type Settings } from './rules/settings.js';
export type { UsedWorkspace, UsedWorkspaces } from './rules/workspaces.js';
export type { ApprovalState, ApprovalStatus, Approvals, GrantState, Grants } from './rules/approvals.js';
export type { ComputerSessionState, Computers, ProcessState, Processes } from './rules/computers.js';
