// @product/testkit：各扩展点的替身、脚本化假模型、记录比对、不变量检查，只用于开发（00 第 4.1 节；11 第 4 至 8 节）。
// 下面每个子目录是一个分区，各线只改自己的分区（分工计划第 6.1 节）。
export * from './core/index.js';
export * from './journal/index.js';
export * from './models/index.js';
export * from './exec/index.js';
export * from './runtime/index.js';
export * from './accept/index.js';
export * from './policy/index.js';
export * from './orchestrator/index.js';
