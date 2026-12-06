// Son Agent Provider (%)04b Section 8, D-23: expand the point Agent"Propertors" (Section 4.2, 02 Section 5.1)subagent_provider).
// of the internal provider (04 § 10)start Directly.AgentRuntime.start;third-party providers are always required visibility: 'opaque Treatment (Section 5.6.02).
import type { AssignmentId, AssignmentPurpose, Layer, ModelRef, SubAgentProviderId, TaskId } from '@product/protocol';
import type { AgentRun, AgentSpec } from '../runtime/index.js';
import type { CollabPort } from './collab.js';

export interface SubAgentProvider {
  readonly id: SubAgentProviderId;
  readonly info: SubAgentProviderInfo;
  start(job: AssignmentJob, host: SubAgentHost): SubAgentRun;
}

export interface SubAgentProviderInfo {
  displayName: string;
  /** opaque: Internal processes are invisible.*/
  visibility: 'full' | 'opaque';
  supports: { instructions: boolean; messages: boolean; stop: 'immediate' | 'best_effort'; takeover: boolean; resume: boolean };
  /** How many floors can it make?*/
  layers: Layer[];
}

export interface AssignmentJob {
  assignmentId: AssignmentId;
  taskId: TaskId;
  rootTaskId: TaskId;
  purpose: AssignmentPurpose;
  role: 'lead' | 'member' | 'solo';
  agent: AgentSpec;
  modelRef: ModelRef;
  layers: Layer[];
  workspace: string;
  /** Programme itemId; submissions have solo/ No programme omitted.*/
  planItemId?: string;
  /** Keep on with the assignment.*/
  resume?: { after: 'interrupted' | 'paused' };
}

/** The provider's only way back: bound to this assignment, all recorded actions are checked in a collaborative arrangement.*/
export interface SubAgentHost extends CollabPort {
  /** → assignment.progress_reported（external）。 */
  progress(note: { text: string; stage?: string }): Promise<void>;
  /** Stop, reassign, trigger when cancelled.*/
  readonly signal: AbortSignal;
}

/** 04 Section 3.1.*/
export type SubAgentRun = AgentRun;
