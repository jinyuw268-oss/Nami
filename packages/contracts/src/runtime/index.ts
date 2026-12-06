// Agent 运行时的接口（04 第 2、3、4、7、9 节）。AgentRole、TextField、SkillId 等嵌在事件数据里，在 protocol。
export type { AgentSpec } from './spec.js';
export type { AgentRun, AgentRuntime, PauseReason, RunInput, StopOutcome, StopReason } from './agent.js';
export type { ContextManifest, SegmentKind } from './context.js';
export type { MemoryAuthor, MemoryChange, MemoryStore } from './memory.js';
export type { SkillCatalog, SkillInfo, SkillSource } from './skills.js';
