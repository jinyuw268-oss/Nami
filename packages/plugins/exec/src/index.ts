// @product/exec：“电脑”的本机实现：第一层工具、沙箱策略、辅助程序客户端、沙箱启动、专用浏览器、桌面与排队（00 第 4.1 节；06）。
// 分区与归属见分工计划第 13.1 节：sandbox/、file-worker/（P1-20）、proxy/（F3）先建空，别的线只往自己的分区里加文件。
export * from './sandbox/index.js';
export * from './file-worker/index.js';
export * from './proxy/index.js';
export * from './plugin/index.js';
export {
  checkWorkspacePath, isInside, resolveReal, sameLocation, toCompareForm,
  type MachineLocations, type RealKind, type RealPath, type WorkspaceCheck, type WorkspaceRefusal,
} from './paths.js';
export {
  denyReadEntries, denyReadEntryFor, expandHome, machineLocations, type DenyReadEntry, type MachineLocationsInput,
} from './locations.js';
export { MAX_LISTED_CHANGES, diffSnapshots, type FileChanges, type FileStamp } from './file-changes.js';
export {
  SNAPSHOT_VARIABLE, buildBaseEnvironment, buildCommandEnv, expandPathVariables, shellInvocation,
  type CommandEnvInput, type PathVariableValues,
} from './env.js';
export { SCRATCH_DIR_NAME, ensureScratch, scratchBase, scratchLayout, shellSnapshotLocation, type ScratchLayout, type ShellSnapshotLocation } from './scratch.js';
export {
  PROBE_TIMEOUT_MS, captureShellSnapshot, probeLoginEnvironment, type ProbeRequest, type ProbeResult, type ProbeRunner,
} from './shell-environment.js';
export {
  BACKGROUND_OUTPUT_BYTES, HEAD_BYTES, OutputWindow, TAIL_BYTES, headAndTail, parseEnvProbe,
  type HeadAndTail, type WindowRead,
} from './output.js';
export { ExecToolError, type ExecErrorCode } from './errors.js';
export { OutputChannel } from './output-channel.js';
export { COUNTED_ONLY_DIRECTORIES, toFileEffects } from './file-changes.js';
export { DEFAULT_MAX_SNAPSHOT_ENTRIES, takeSnapshot, type Snapshot } from './snapshot.js';
export {
  DEFAULT_TIMEOUT_SEC, MAX_STDIN_BYTES, MAX_TIMEOUT_SEC, startCommand,
  type CommandRunDeps, type PolicyRequest, type PolicySource, type StartOptions, type StartedCommand,
} from './command-run.js';
export {
  BackgroundProcesses, MAX_BACKGROUND_PER_AGENT, type ProcessExitReason, type ProcessOutput, type ProcessReporter, type StopOutcome,
} from './processes.js';
export { LocalFileOps } from './file-ops.js';
export { compileGlob } from './glob.js';
export { sha256Hex } from './file-common.js';
export { LOCAL_COMPUTER_ID, LocalComputerProvider, LocalFs, validateWorkspace, type FileExecutor, type LocalFsDeps } from './computer.js';
export { FS_PROVIDER_ID, FsToolProvider } from './tools.js';
export { formatCommandResult } from './tools-cmd.js';
export { jsonSchemaFor, type ToolDeps } from './tools-common.js';
export {
  POOL_EXHAUSTED_MESSAGE, ProxyNetBroker, identifyByPort, type NetBroker, type NetLease, type NetRunStart,
} from './net-broker.js';
