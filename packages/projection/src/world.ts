// State of the World (01 Section 7.2): Fields where rules are extrapolated... field has been added to one field, field name follows 01 Section 7.2 WorldState.
import { coreEventCatalog, type ApprovalMode, type EventEnvelope, type ModelRef } from '@product/protocol';
import { createProjection, type Projection } from './projection.js';
import type { Tracked } from './tracked.js';
import { agents, type Agents } from './rules/agents.js';
import { approvals, grants, mode, type Approvals, type Grants } from './rules/approvals.js';
import { assignments, type Assignments } from './rules/assignments.js';
import { instructions, type Instructions } from './rules/instructions.js';
import { messages, type Messages } from './rules/messages.js';
import { modelCalls, type ModelCalls } from './rules/model-calls.js';
import { computers, processes, type Computers, type Processes } from './rules/computers.js';
import { defaultModel } from './rules/default-model.js';
import { settings, type Settings } from './rules/settings.js';
import { handoffs, type Handoffs } from './rules/handoffs.js';
import { plans, type Plans } from './rules/plans.js';
import { statusClaims, type StatusClaims } from './rules/status-claims.js';
import { tasks, type Tasks } from './rules/tasks.js';
import { toolCalls, type ToolCalls } from './rules/tool-calls.js';
import { usage, type UsageState } from './rules/usage.js';
import { usedWorkspaces, type UsedWorkspaces } from './rules/workspaces.js';

export interface WorldState {
  agents: Agents; tasks: Tasks; plans: Plans; assignments: Assignments; handoffs: Handoffs;
  statusClaims: StatusClaims;
  toolCalls: ToolCalls; modelCalls: ModelCalls; messages: Messages; instructions: Instructions;
  approvals: Approvals; grants: Grants; mode: Tracked<ApprovalMode>;
  computers: Computers; processes: Processes;
  usedWorkspaces: UsedWorkspaces;
  usage: UsageState;
  settings: Settings;
  defaultModel: Tracked<ModelRef | null>;
}

/** The type of core directory is known, and it is up to the current version; ext.* and skip count not found in the directory (01 Section 7.5 Article 4, 5).*/
export function recognizeCore(event: EventEnvelope): EventEnvelope | undefined {
  return coreEventCatalog.upcast(event);
}

export function createWorldProjection(options: { checkBasis?: boolean } = {}): Projection<WorldState> {
  const parts = {
    agents, tasks, plans, assignments, handoffs, statusClaims,
    toolCalls, modelCalls, messages, instructions,
    approvals, grants, mode,
    computers, processes,
    usedWorkspaces, usage, defaultModel, settings,
  };
  return createProjection<WorldState>({ parts, recognize: recognizeCore }, options);
}
