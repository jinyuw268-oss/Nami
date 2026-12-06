// @product/contracts：扩展点与服务的接口声明，只有类型（00 第 4.1 节；按 00 第 9.2 节归属各章）。
// 下面每个子目录对应一章。事件的数据类型和嵌在里面的类型（Capability、RecordedAssembly、RetentionPolicy、ModelRef 等）
// 在 protocol（P1-06），从 @product/protocol 引用，这里不另写也不转出。
export * from './plugin/index.js';
export * from './journal/index.js';
export * from './gateway/index.js';
export * from './models/index.js';
export * from './secrets/index.js';
export * from './tools/index.js';
export * from './runtime/index.js';
export * from './orchestrator/index.js';
export * from './exec/index.js';
export * from './policy/index.js';
