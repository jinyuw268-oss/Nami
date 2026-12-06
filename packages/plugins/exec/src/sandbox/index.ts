// 沙箱启动器与策略（06 第 4 节）：SandboxLauncher（拼启动说明、调 sandbox-run、读结果文件、sandbox-probe 转 SandboxSupport）、
// SandboxPolicy 的构建、第 3 档推断。归 F 线 P1-20（分工计划第 13.1 节）。
export {
  DEFAULT_DRAIN_MS, HelperSandboxLauncher, SandboxSetupError, type HelperLauncherDeps, type SetupErrorCode,
} from './helper-launcher.js';
export { reapOrphan, psProbe, type ProcessProbe, type ReapOutcome } from './orphans.js';
export { SandboxWatch, type RunWatch, type WatchState } from './watch.js';
export { SecretInEnvError, fieldPath, productTokenFields, type TokenField } from './token-scan.js';
export { DEFAULT_GRACE_MS, buildLaunchSpec, sandboxSupportSchema, startedMarkerSchema, wrapperResultSchema, type SpecInput } from './wire.js';
export { RESULT_FILE, STARTED_FILE, readStartedMarker, runDirectory, type MarkerRead } from './marker.js';
export {
  autoExecWriteDeny, buildPolicy, withOncePaths, type ExecSettings, type PolicyInput, type PolicySubject,
} from './policy.js';
export { SandboxFsWorkerPolicySource, SandboxPolicySource, type SandboxPolicySourceDeps } from './policy-source.js';
export { MAX_INFERRED, inferDenials, type InferInput } from './infer.js';
