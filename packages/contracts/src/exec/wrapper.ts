// Packaging for supporting procedures (06b Section 6: This aircraft service will be LaunchSpec Write a line JSON (a) Standard input for the packaging process,
// Packaging process WrapperResult Write <Data Catalogue>/exec/runs/<runId>/result.json;violation records are permanent sandbox-watch Receipt (Section 6.5).
import type { EpochMs, RunId } from '@product/protocol';
import type { SandboxPolicy, SandboxSetupErrorCode } from './sandbox.js';

/** probe () Results ()06b I'm sorry 6.1 Section). */
export interface SandboxSupport {
  /** For display and recording only, for example "sandbox-exec/base-v1". */
  mechanism: string;
  /** exec.netAllowAll Let's go.proxy Relax, do it in the agent.*/
  netModes: ('none' | 'proxy')[];
  /** Can you just let go to your own proxy port.*/
  proxyOnlyLoopback: boolean;
  /** Whether to move the loop, only the specified port is denied; when not supported exec.allowLocalBinding- No, you can't.*/
  loopbackDenyPorts: boolean;
  /** Can you let me go by path?Unix Socket (in %1)exec.allowUnixSockets). */
  unixSocketAllow: boolean;
  /** Can you reject subpaths and path patterns in a writeable directory?V-10-9;without support 06 No distribution writeDeny, writeDenyPatterns. */
  writeDeny: boolean;
  /** Supported or not read.mode='only'. */
  readAllowList: boolean;
  execRestriction: boolean;
  detection: ('os_error' | 'os_log' | 'inferred')[];
  limits: ('wall' | 'processes' | 'memory')[];
  /** The true path of the system to the temporary directory given to the user; and enter a writeable temporary directory of the system (see box).06b Section 9 tempWritable). */
  userTempDir?: string;
}

/** Start Note (%1)06b Section 6.2.*/
export interface LaunchSpec {
  v: 1;
  runId: RunId;
  program: string;
  args: string[];
  cwd: string;
  /** none No system sandboxes, no rules, just process groups, custody, collection and outcome documents.*/
  sandbox: 'enforce' | 'none';
  /** Paths have been standardized; sandbox Yes enforce And the time will come, for none No time.*/
  policy?: SandboxPolicy;
  /** The target process sees only these variables.*/
  env: Record<string, string>;
  /** enforce The packaging process is forced to add "not readable"; both of them write the results to dataDir/exec/runs/<runId>/. */
  dataDir: string;
  /** Watch it, it's over the whole tree when it's gone.*/
  servicePid: number;
  /** grace on stop, default 3000.*/
  graceMs: number;
}

/** Outcome document (in thousands of United States dollars)06b Section 6.4.*/
export interface WrapperResult {
  v: 1;
  runId: RunId;
  setupError?: { code: SandboxSetupErrorCode; message: string };
  pid?: number;
  startedAt?: EpochMs;
  endedAt: EpochMs;
  exitCode: number | null;
  signal: string | null;
  killed: 'no' | 'graceful' | 'forced';
  trigger?: 'stop' | 'parent_gone' | 'wall_limit';
  sandbox: 'enforce' | 'none';
  /** Not the offspring who were alive in the process group, but the report.*/
  leftovers: { pid: number; command: string }[];
  /** Number of processes that are still alive and that are terminated together after the main process has been withdrawn; no.*/
  reaped: number;
  /** enforce"sandbox-exec/base-v1", none Time "none". */
  mechanism: string;
}

/**
 * "Activating" tag <Data Catalogue>/exec/runs/<runId>/started.json (06b Section 6.4: The packaging process is written at the moment when the target is achieved.
 * When the outcome document is missing: no markings are not up (see para.setup_failed); marked up, and the packing process is gone (RunResult.wrapperLost).
*/
export interface StartedMarker {
  v: 1;
  runId: RunId;
  /** (a) The main process number of the target, which is also its process group number; enforce- It's time.sandbox-exec The process number, it was replaced by the target program, and the process number was unchanged.*/
  pid: number;
  /** Wall clock time before the packaging process starts target; in the outcome document startedAt It's the same value.*/
  startedAt: EpochMs;
}

/** sandbox-watch A record of violations was handed over (see below).06b Section 6.5.*/
export interface WatchedDenial {
  /** Run tags in the rules; record unrecognized for tags dropped.*/
  runId: RunId;
  /** forbidden-link-priv Fine.write; signal, lsopen Remember exec, mach-lookup, sysctl First category read (06 Section 4.4)*/
  op: 'read' | 'write' | 'net' | 'exec';
  /** The system gives the original operating name, such as "file-write-create","mach-lookup". */
  operation: string;
  /** Path, service name; external connection only port, no target address.*/
  target: string;
  pid: number;
  at: EpochMs;
}

/** sandbox-watch Life cycle row on standard error (06b Section 6.5; it exits by exit code 69.ms It's the milliseconds from up to readiness.*/
export type WatchLifecycle = { watch: 'ready'; logPid: number; ms: number } | { watch: 'error'; message: string };
