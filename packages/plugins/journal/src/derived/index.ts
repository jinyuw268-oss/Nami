// derived/：派生数据 derived.db（01 第 6.1 节，可删可重建）与启动时核对最后 1000 条和触发器（9.1 第 1 步）。
// 归 B（分工计划 13.2 节，P1-10b）。
export { DerivedStore } from './derived-store.js';
export { checkFactsAtStartup, STARTUP_CHECK_WINDOW, type StartupCheck } from './startup-check.js';
