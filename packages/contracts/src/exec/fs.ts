// First tier: document tools and commands (06 Section 3; full text of type 06b Section 13. Documentation tools Agent A file process is executed, and orders are passed through the sandbox starter.
import type { AgentId, BlobRef, EpochMs, ResolvedPath, RunId, TaskId, ToolCallId } from '@product/protocol';
import type { DenialRecord, ExecBoundary } from './sandbox.js';

export interface FsCapability {
  resolve(path: string, ctx: FsContext, base?: { cwd: string }): Promise<ResolvedPath>;
  /** Documentation tools, through the documentation process*/
  file(op: FsOp, ctx: FsContext): Promise<FsOpResult>;
  /** Command; backstage process started here.*/
  run(spec: CommandSpec, ctx: FsContext): Promise<CommandRun>;
}

export interface FsContext {
  agentId: AgentId; rootTaskId: TaskId; toolCallId: ToolCallId; workspace: string; boundary: ExecBoundary;
  /** This operation's canceled and timed out: timeoutMs Remove Tool.timeoutFor; to be disabled at point or cancellation and the work process kept.*/
  signal?: AbortSignal;
  timeoutMs?: number;
}
export interface CommandSpec { command: string; cwd?: string; timeoutSec?: number; stdin?: string; background?: { name: string } }

export interface CommandRun {
  readonly runId: RunId;
  readonly output: AsyncIterable<{ stream: 'stdout' | 'stderr'; bytes: Uint8Array; at: EpochMs }>;
  stop(): Promise<void>;
  readonly result: Promise<{
    exitCode: number | null; signal: string | null; timedOut: boolean; durationMs: number;
    outputRef: BlobRef; denials: DenialRecord[]; networkHosts: string[];
    /** From ctx.boundary.sandbox. */
    sandbox: 'enforce' | 'none';
    /**。 */
    leftovers: { pid: number; command: string }[];
    /** Number of processes in groups that end after the main process exits*/
    reaped: number;
    /** Provisional: 06b No, not in section 13.RunResult.killed (06 Section 4.5); cmd_stop and the result is for it (Section 3.3); optional to not interrupt F Existing realizations*/
    killed?: 'no' | 'graceful' | 'forced';
    /** Give the 04 map FileEffect[ ] with effectsComplete (06 Section 3.4)*/
    effects: { created: string[]; modified: string[]; deleted: string[]; complete: boolean };
  }>;
}

/** Corresponds to the document tool in Section 3.3.*/
export type FsOp =
  | { op: 'read'; path: string; offset?: number; limit?: number }
  | { op: 'list'; path: string; depth?: number; glob?: string }
  | { op: 'search'; pattern: string; path?: string; glob?: string; maxResults?: number }
  | { op: 'write'; path: string; content: string; expectedHash?: string }
  | { op: 'edit'; path: string; edits: { old: string; new: string; replaceAll?: boolean }[]; expectedHash?: string }
  | { op: 'move'; from: string; to: string; overwrite?: boolean }
  | { op: 'delete'; path: string; recursive?: boolean }
  | { op: 'mkdir'; path: string };

export type FsOpResult =
  /** effects Same as the map.FileEffect[]; fs_move Report move. */
  | { ok: true; data: object; effects?: { created: string[]; modified: string[]; deleted: string[]; moved?: { from: string; to: string }[]; backups?: BlobRef[] } }
  /** denied_by_sandbox Time 06. Save sandbox.denied (06 Section 4.4, 1st tranche)*/
  | { ok: false; error: 'not_found' | 'conflict' | 'not_unique' | 'too_large' | 'binary' | 'denied_by_sandbox' | 'io_error'; path?: string; message: string };
