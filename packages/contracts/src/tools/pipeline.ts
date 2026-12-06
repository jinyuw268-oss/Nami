// Tool line (04 Section 5.3): Registering and award approval of resource preparation Start implementation of end of end of process Backfilling; a set of calls will be made one by one according to the rules of Section 3.3 of 04.
// No Variable I-08 (Perception before execution) by the order of the writing of step 5; I-13, I-14 Checked on step five.
import type { AssignmentId, Layer, ModelCallId, TaskId, ToolCallId } from '@product/protocol';
import type { CollabPort } from '../orchestrator/index.js';
import type { AgentSpec } from '../runtime/index.js';
import type { Tool, ToolResultPart } from './tool.js';

/**
 * A set of called context.workspace, layers, collab* The present document is being issued without formal editing.run Context not available, but step 6 for tool ToolExecContext (04 Section 5.1),
 * The assignment is being carried in by the circular.collab Only to the tool of collaboration.
 */
export interface ToolCallBatchContext {
  agent: AgentSpec; assignmentId: AssignmentId; rootTaskId: TaskId; tools: Tool[]; signal: AbortSignal;
  workspace: string; layers: Layer[]; collab?: CollabPort;
}

/** Process all the tools in a model response and return to the results of the model in the original order.*/
export interface ToolCallPipeline {
  run(
    batch: { modelCallId: ModelCallId; calls: { toolCallId: ToolCallId; name: string; args: unknown }[] },
    ctx: ToolCallBatchContext,
  ): Promise<ToolResultPart[][]>;
}
