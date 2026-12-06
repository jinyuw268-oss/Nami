// 工具管线（04 第 5.3 节）：登记 → 判定 → 审批 → 资源准备 → 开始 → 执行 → 结束 → 回填；一批调用按 04 第 3.3 节的规则逐个走。
// 不变量 I-08（先判定后执行）靠第 5 步的写入顺序；I-13、I-14 靠第 5 步的前提检查。
import type { AssignmentId, Layer, ModelCallId, TaskId, ToolCallId } from '@product/protocol';
import type { CollabPort } from '../orchestrator/index.js';
import type { AgentSpec } from '../runtime/index.js';
import type { Tool, ToolResultPart } from './tool.js';

/**
 * 一批调用的上下文。workspace、layers、collab 是暂定：04 第 5.3 节的 run 上下文没有，但第 6 步给工具的 ToolExecContext 要（04 第 5.1 节），
 * 由做事循环从这次委派取来传入；collab 只交给协作工具。
 */
export interface ToolCallBatchContext {
  agent: AgentSpec; assignmentId: AssignmentId; rootTaskId: TaskId; tools: Tool[]; signal: AbortSignal;
  workspace: string; layers: Layer[]; collab?: CollabPort;
}

/** 处理一次模型回复里的全部工具调用，按原顺序返回给模型的结果。 */
export interface ToolCallPipeline {
  run(
    batch: { modelCallId: ModelCallId; calls: { toolCallId: ToolCallId; name: string; args: unknown }[] },
    ctx: ToolCallBatchContext,
  ): Promise<ToolResultPart[][]>;
}
