// 第一层：文件工具与命令（06 第 3 节；类型全文在 06b 第 13 节）。文件工具经每个 Agent 一个的文件工作进程执行，命令经沙箱启动器。
import type { AgentId, BlobRef, EpochMs, ResolvedPath, RunId, TaskId, ToolCallId } from '@product/protocol';
import type { DenialRecord, ExecBoundary } from './sandbox.js';

export interface FsCapability {
  resolve(path: string, ctx: FsContext, base?: { cwd: string }): Promise<ResolvedPath>;
  /** 文件工具，经文件工作进程。 */
  file(op: FsOp, ctx: FsContext): Promise<FsOpResult>;
  /** 命令；后台进程也从这里启动。 */
  run(spec: CommandSpec, ctx: FsContext): Promise<CommandRun>;
}

export interface FsContext {
  agentId: AgentId; rootTaskId: TaskId; toolCallId: ToolCallId; workspace: string; boundary: ExecBoundary;
  /** 这一次操作的取消与超时：timeoutMs 取 Tool.timeoutFor 的值；到点或取消时操作作废、工作进程留着。 */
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
    /** 取自 ctx.boundary.sandbox。 */
    sandbox: 'enforce' | 'none';
    /**。 */
    leftovers: { pid: number; command: string }[];
    /** 主进程退出后一并结束的组内进程个数。 */
    reaped: number;
    /** 暂定：06b 第 13 节没写，取包装进程报的 RunResult.killed（06 第 4.5 节）；cmd_stop 的结果要它（06 第 3.3 节）；可选是为了先不打断 F 现有的实现。 */
    killed?: 'no' | 'graceful' | 'forced';
    /** 交给 04 时映射成 FileEffect[] 与 effectsComplete（06 第 3.4 节）。 */
    effects: { created: string[]; modified: string[]; deleted: string[]; complete: boolean };
  }>;
}

/** 与 06 第 3.3 节的文件工具一一对应。 */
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
  /** effects 同样映射成 FileEffect[]；fs_move 报 move。 */
  | { ok: true; data: object; effects?: { created: string[]; modified: string[]; deleted: string[]; moved?: { from: string; to: string }[]; backups?: BlobRef[] } }
  /** denied_by_sandbox 时 06 另写 sandbox.denied（06 第 4.4 节第 1 档）。 */
  | { ok: false; error: 'not_found' | 'conflict' | 'not_unique' | 'too_large' | 'binary' | 'denied_by_sandbox' | 'io_error'; path?: string; message: string };
