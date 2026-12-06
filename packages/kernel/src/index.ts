// @product/kernel：插件登记、装配、生命周期、扩展点、能力检查、受保护位置、进程外插件的消息桥（00 第 4.1 节；02）。
// TODO(P1-13-6)：进程外插件那一侧的引导入口（plugin-sdk/src/bootstrap/，打包产物 plugin-bootstrap）归内核，第三方插件不在阶段 1，这一阶段不做。
export * from './channel/index.js';
export { isPointId, isSlotId, POINT_SPECS, SLOT_ORDER, SLOT_SPECS, SUPPORTED_CONTRIBUTION_VERSION } from './registry.js';
export { checkBuiltinManifest } from './manifest.js';
export { createLogger, type LoggerOptions, type LogSink } from './logger.js';
export { FileLogSink, utcDate, type FileLogSinkOptions } from './log-file.js';
export {
  ASSEMBLY_FILE, assemblyHash, assemblySchema, loadAssembly, resolveSlots, writeAssemblyFile,
  type AssemblyLoad, type LoadAssemblyOptions, type ResolvedSlots,
} from './assembly.js';
export { checkDrift, recordedAssemblyOf, type AssemblyFileState, type DriftResult } from './drift.js';
export { bindJournal, isJournalCore } from './context.js';
export { Kernel, KernelStartError, type KernelOptions } from './kernel.js';
export { OwnerAdmin, type AdminAssembly, type AdminContext, type AdminDeps, type AdminFailure, type AdminResult, type OwnerAction } from './admin.js';
