// Fitting of tool testing: in-house LocalFs Substitute starter, border caller in context.boundaryFor Here.
import type { DenialRecord, ExecBoundary, SandboxLauncher, ToolExecContext, Tool } from '@product/contracts';
import type { AgentId, AssignmentId, Seq, TaskId, ToolCallId } from '@product/protocol';
import { LocalFs, type FileExecutor } from '../../src/computer.js';
import type { ToolDeps } from '../../src/tools-common.js';
import { FsToolProvider } from '../../src/tools.js';
import { runEnv, type RunEnv } from './run-env.js';

export interface ToolEnv {
  env: RunEnv;
  fs: LocalFs;
  tools: Map<string, Tool>;
  denials: DenialRecord[];
  emitted: { stream: 'stdout' | 'stderr'; text: string }[];
  exec(options?: { agent?: AgentId; signal?: AbortSignal }): ToolExecContext;
  close(): Promise<void>;
}

export const ENFORCE: ExecBoundary = { mode: 'workspace_auto', sandbox: 'enforce', extraWritable: [], extraReadable: [] };

export function toolEnv(options: Parameters<typeof runEnv>[0] & {
  images?: boolean; hints?: string[]; boundary?: ExecBoundary; launcherOverride?: SandboxLauncher; files?: FileExecutor;
} = {}): ToolEnv {
  const env = runEnv(options);
  const denials: DenialRecord[] = [];
  const emitted: ToolEnv['emitted'] = [];
  const fs = new LocalFs({
    ...env.deps, ...(options.launcherOverride === undefined ? {} : { launcher: options.launcherOverride }), ...(options.files === undefined ? {} : { files: options.files }),
    reporter: { started: () => undefined, exited: () => undefined },
  });
  const deps: ToolDeps = {
    boundaryFor: () => Promise.resolve(options.boundary ?? ENFORCE),
    agentHints: options.hints ?? [],
    reportDenials: (_ctx, records) => { denials.push(...records); return Promise.resolve(records.map((_record, index): Seq => denials.length - records.length + index + 1)); },
    clock: env.clock,
  };
  const tools = new Map(new FsToolProvider(deps, fs).toolsFor({ layers: ['fs'], model: { input: { images: options.images ?? false } } }).map((tool) => [tool.name, tool]));
  return {
    env, fs, tools, denials, emitted,
    exec: (change = {}) => ({
      agentId: change.agent ?? ('agt_1' as AgentId), assignmentId: 'asg_1' as AssignmentId, toolCallId: 'tcl_1' as ToolCallId, rootTaskId: 'tsk_1' as TaskId,
      layers: ['fs'], workspace: env.workspace, signal: change.signal ?? new AbortController().signal,
      emitOutput: (stream, text) => { emitted.push({ stream, text }); }, blobs: env.blobs,
    }),
    close: async () => { await fs.processes.endAll('agt_1' as AgentId); await fs.processes.endAll('agt_2' as AgentId); env.cleanup(); },
  };
}

/** Take out the tools and press its own.validate Parameters for resolution (checking first and then executing as a pipe).*/
export function parsed(found: ToolEnv, name: string, args: unknown): { tool: Tool; args: unknown } {
  const tool = found.tools.get(name);
  if (tool === undefined) throw new Error(`没有工具 ${name}`);
  const checked = tool.validate(args);
  if (typeof checked === 'object' && checked !== null && 'error' in checked && typeof checked.error === 'string' && Object.keys(checked).length === 1) throw new Error(`参数不合格：${checked.error}`);
  return { tool, args: checked };
}

export async function call(found: ToolEnv, name: string, args: unknown, exec: ToolExecContext = found.exec()): ReturnType<Tool['execute']> {
  const { tool, args: checked } = parsed(found, name, args);
  return tool.execute(checked, exec);
}

export function textOf(outcome: Awaited<ReturnType<Tool['execute']>>): string {
  return outcome.content.map((part) => (part.kind === 'text' ? part.text : `[${part.kind}]`)).join('\n');
}
