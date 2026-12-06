// 做事循环（04 第 3 节）、deliver、fail、内置子 Agent 提供者（04 第 10 节）、tool.* 事件、runtime 位置的内置插件。归 E（分工计划第 13.2、13.6 节）。
export { BuiltinAgentRuntime, type AgentLoopDeps, type LoopWorld, type RunEnd } from './loop.js';
export { collabToolProvider } from './collab-tools.js';
export { inboxInstruction, utcText, type InboxInstruction, type InboxInstructions } from './instructions.js';
export { builtinSubAgentProvider } from './provider.js';
export { claimStatus, withReportStatus } from './report-status.js';
export { requestPermissionProvider } from './request-permission.js';
export { briefOf, createRuntimePlugin, recoverDrafts, RUNTIME_PLUGIN_ID, type RuntimePluginOptions } from './plugin.js';
