// 工具登记处 ToolRegistry 与八步工具管线 ToolCallPipeline（04 第 5 节）。归 E2（分工计划第 13.2、13.6 节）。
export { backfill, rejectionText, resultText, type BackfillItem, type CallEnd } from './backfill.js';
export { executeTool, INTERRUPT_GRACE_MS, SERVICE_STOPPING, serviceStopping, stopReasonOf, type ExecEnd, type StopReason } from './execute.js';
export { OutputWriter, type OutputDeps } from './output.js';
export { RuntimeToolPipeline, type PipelineDeps, type SettledCall } from './pipeline.js';
export { ARGS_INLINE_BYTES, registerBatch, type BatchCall, type Registered, type RegisterDeps } from './register.js';
export { exposedToolName, RuntimeToolRegistry, TOOL_NAME, type ToolOrigin } from './registry.js';
