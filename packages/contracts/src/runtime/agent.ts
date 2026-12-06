// Circular (04 Section 3.1): Location "Circulations of Doing" (00 Section 4.2, 02 Section 5.1)runtime), the first edition is only served by an internal plugin (04 Section 1.4).
// You don't write missions and assignments directly, you just go through them.SubAgentHost Report, check and write the incident by collaborative programming.
import type { AssignmentError, AssignmentId, ComputerSessionId, MessageId, ModelCallId, PlanId, Seq, TaskId, ToolCallId } from '@product/protocol';
import type { AssignmentJob, SubAgentHost } from '../orchestrator/index.js';

/** Once.start Runs a session of an assignment; resumes and continues start Once.*/
export interface AgentRuntime {
  start(job: AssignmentJob, host: SubAgentHost): AgentRun;
}

export interface AgentRun {
  /** There are new inputs; the cycle is removed between the next two steps. The inner realization is only when "awaken" and the input is read again from the extrapolation state.*/
  notify(input: RunInput): void;
  /** The cycle stops between two steps on return.*/
  pause(reason: PauseReason): Promise<void>;
  resume(): void;
  /**
 * The model is being called when you return, the call is written to the end event. Except that service_stopping The call is not always approved, it is not written in the same order of call, it is not written in the same order.
 * Yes.StopOutcome.tools The newspaper.not_started,Recovery from next start 01 I'm sorry 9.1 Surplus(Like being killed by force.).
*/
  stop(reason: StopReason): Promise<StopOutcome>;
  /** error: Circulatory failure (04 Section 3.1), organized in collaboration assignment.failed (04b I'm sorry 8 Section). */
  readonly done: Promise<{ outcome: 'completed' | 'failed' | 'cancelled' | 'interrupted'; error?: AssignmentError }>;
}

export type RunInput =
  /** intervention.instruction_added。 */
  | { kind: 'instruction'; seq: Seq }
  | { kind: 'message'; messageId: MessageId }
  /** Send back the results to the supervisor.*/
  | { kind: 'report'; assignmentId: AssignmentId }
  | { kind: 'plan'; planId: PlanId; revision: number; outcome: 'confirmed' | 'rejected' }
  /** Rewind upstream.*/
  | { kind: 'upstream'; taskId: TaskId }
  /** Take over and hand it over.*/
  | { kind: 'released'; computerSessionId: ComputerSessionId };

export type PauseReason = 'budget' | 'user' | 'takeover';
/** with 03 StopReason (The cause of cessation of model responses) Same meaning (04 Section 3.1).*/
export type StopReason = 'stopped' | 'reassigned' | 'plan_changed' | 'parent_cancelled' | 'service_stopping';

export interface StopOutcome {
  abortedModelCall?: ModelCallId;
  tools: { toolCallId: ToolCallId; outcome: 'not_started' | 'not_done' | 'partial' | 'unknown' | 'finished' }[];
}
