// @product/kernel Plugin registration, assembly, life cycle, extension points, capability checks, protected locations, news bridge for external process plugins (00 Section 4.1; 02).
// TODO (P1-13-6: The lead entrance on the side of the external plugin (plugin-sdk/src/bootstrap/Pack the product.plugin-bootstrap The kernel is not in phase 1, not in this phase.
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
