// 工具与工具管线的接口（04 第 5 节）。ToolCallFacts、ToolErrorCode 嵌在 tool.* 事件数据里，在 protocol。
export type {
  ComputerAcquireContext, ThirdPartyToolInfo, Tool, ToolExecContext, ToolFactsContext, ToolOutcome, ToolProvider, ToolRegistry, ToolResultPart, ToolsetContext,
} from './tool.js';
export type { ToolCallBatchContext, ToolCallPipeline } from './pipeline.js';
