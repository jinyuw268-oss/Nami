// Sandbox policy, execution of boundary and sandbox starter (06 Section 4): Location sandbox (Preserved, 02 Section 5.1)SandboxLauncher.
// The strategy is translated into the sandbox rules of the systems by the packaging of the supporting program (see table 2).06b Section 6, 10: Data directories are forced by secondary programs not to read and write, and callers cannot be removed.
import type { ActorRef, AgentId, ApprovalMode, EpochMs, PluginId, RunId, ToolCallId } from '@product/protocol';
import type { SandboxSupport } from './wrapper.js';

export interface SandboxPolicy {
  v: 1;
  read:
    /** Default: All readable, only unreadable (data directories are forced by a secondary program, here you are playing)exec.denyRead). */
    | { mode: 'all_except'; deny: PathRule[] }
    /** Read only these and add the system location required to run; the first version does not have the main object (not the plugin in the sandbox) and leaves it for later.*/
    | { mode: 'only'; allow: PathRule[] };
  /** Only that's possible, and the rest is not.*/
  write: PathRule[];
  /** The subpaths in the writeable range that are still read-only (06 AE configuration of Section 4.2, shell Set up a snapshot.*/
  writeDeny?: PathRule[];
  /** Idem, by path mode.git/hooks,.git/config). */
  writeDenyPatterns?: PathPattern[];
  /** proxy: only their own proxy port (Section 4.3 of 06); exec.netAllowAll It's the same when it's opened. It's the agent who relaxes.*/
  net: { mode: 'none' } | { mode: 'proxy'; proxyPort: number; loopback: Loopback };
  /** Release Connectiond Unix Socket (sets)exec.allowUnixSockets); defaulted on none.*/
  unixSockets?: PathRule[];
  exec: { mode: 'any' } | { mode: 'initial_only' } | { mode: 'allow'; paths: PathRule[] };
  /** Do your best, see.06b Section 10*/
  limits?: { wallSeconds?: number; processes?: number; memoryBytes?: number };
}

export type Loopback =
  /** Default: Only your proxy port is connected to the loop, not listening.*/
  | 'proxy_only'
  /** Settings exec.allowLocalBinding Open: Listen, connect to the loop port, only a few (port of this product and others) are rejected Agent. To the port of the agent.*/
  | { denyPorts: number[] };

/** path It's the real path after the norm.*/
export interface PathRule { path: string; subtree: boolean }
/** root It is the true path after standardization, literally; pattern Yes.root The relative pattern below, only recognize `**`(Arbitrary level) and `*`(any character in a single paragraph)*/
export interface PathPattern { root: string; pattern: string }

/** Enforcement of the boundary (06 Section 4.2): by 05 PolicyEngine.boundaryFor Give, decide which line to use the default policy sheet, which additional path to write.*/
export interface ExecBoundary {
  /** 05 type; deciding which line to use the table*/
  mode: ApprovalMode;
  /** none: completely unsegregated or this call is run outside the approved sandbox; file tools are called consistently to enforce Except for the complete release.*/
  sandbox: 'enforce' | 'none';
  /** Additional written paths obtained by the mandate (both during this mandate and thereafter); sandbox Yes none Not now.*/
  extraWritable: PathRule[];
  /** For only exec.denyRead Exception: Have you been allowed to read somewhere you're not allowed to read.*/
  extraReadable: PathRule[];
  /**
 * The file tool was approved for "This Only" folder externals (in the working folder)fs_outside, auto_exec_config The extra writing position, the object that the user approved.
 * Only boundaryFor The one with the...toolCallId This call is effective: the document tool then starts a one-time document work process (writeable = permanent plus) and then goes back;
 * Permanent file working process boundary unchanged, not restarted (06 Section 3.2). Not tied toolCallId, not a document tool, without such approval; sandbox Yes none Not once.
*/
  onceWritable?: PathRule[];
  /** Idem, read your own banned place.exec.denyRead) was granted more reading places than this one.*/
  onceReadable?: PathRule[];
}

/** View and clear the draft area (06 Section 4.2); scratch.status, scratch.clear-Turn it.*/
export interface ScratchAdmin {
  /** Every time it counts, no cache.*/
  status(agentId: AgentId): Promise<{ bytes: number; files: number }>;
  /** returns the bytes that have been deleted;writing sandbox.scratch_cleared. */
  clear(agentId: AgentId, actor: ActorRef): Promise<{ bytes: number }>;
}

export interface SandboxLauncher {
  /** Which mechanisms are supported by this machine (in the form of a new system)06b I'm sorry 6.1 Section). */
  probe(): Promise<SandboxSupport>;
  launch(req: LaunchRequest): Promise<SandboxedProcess>;
}

export interface LaunchRequest {
  runId: RunId;
  program: string; args: string[]; cwd: string;
  /** none No system sandbox, no rules.*/
  sandbox: 'enforce' | 'none';
  /** sandbox Yes enforce And the time will come, for none No time.*/
  policy?: SandboxPolicy;
  /** The target process sees only these variables (06 Section 3.4).*/
  env: Record<string, string>;
  /** command: Standard input is written off; channel- Long-term two-way (document work process, plugin, MCP). */
  stdio: 'command' | 'channel';
  stdin?: Uint8Array;
  /** grace limit at stop, default 3000; at startup, to the packaging process (06b Section 6.2 LaunchSpec.graceMs I can't change it again.*/
  graceMs?: number;
  subject:
    | { kind: 'tool_call'; toolCallId: ToolCallId; agentId: AgentId }
    | { kind: 'fs_worker'; agentId: AgentId }
    | { kind: 'plugin'; pluginId: PluginId }
    | { kind: 'mcp_server'; serverId: string };
}

export interface SandboxedProcess {
  readonly runId: RunId;
  readonly stdout: AsyncIterable<Uint8Array>;
  readonly stderr: AsyncIterable<Uint8Array>;
  /** Just...channel. */
  readonly stdin?: WritableStream<Uint8Array>;
  /** Call it out first, and then kill it.LaunchRequest.graceMs Freeze,We can't change it again.(06 I'm sorry 4.5 Section). */
  stop(): Promise<void>;
  /** Never refuse: Start failure (in package process)setupError) is one of the normal results, given setup_failed; no one will wait for it to get the process out of the process for unprocessed refusals (06 Section 4.5).*/
  readonly exited: Promise<RunExit>;
}

/** How did the process end (06 Section 4.5.launch You can't go here without a letter.*/
export type RunExit =
  | ({ kind: 'exited' } & RunResult)
  | { kind: 'setup_failed'; error: SandboxSetupError };

export type SandboxSetupErrorCode = 'bad_spec' | 'unsupported_policy' | 'spawn_failed' | 'sandbox_failed';

/** Packaging process setupError (06b Section 6.4, or the packaging process leaves no available outcome document (Section 6.4)sandbox_failed).contracts Only type. Press when you recognize.name Judge.*/
export interface SandboxSetupError extends Error {
  readonly name: 'SandboxSetupError';
  readonly code: SandboxSetupErrorCode;
}

export interface RunResult {
  exitCode: number | null;
  signal: string | null;
  durationMs: number;
  killed: 'no' | 'graceful' | 'forced';
  sandbox: 'enforce' | 'none';
  /** Section 4.4 2-3: Received at time of cash; late events only.*/
  denials: DenialRecord[];
  /** When they stopped, they were found by father and son, not by offspring who were alive in the process group; only report, not end.*/
  leftovers: { pid: number; command: string }[];
  /** Number of processes that are still alive and that are terminated together after the main process has been withdrawn (06 Section 4.5 3a Step.*/
  reaped: number;
  /** Targets are up, packing process is out, no outcome document: the target may have been operational and the results are unknown (06 Section 4.5 step 5).*/
  wrapperLost?: true;
}

export interface DenialRecord { op: 'read' | 'write' | 'net' | 'exec'; target: string; via: 'os_log' | 'inferred'; at: EpochMs }
