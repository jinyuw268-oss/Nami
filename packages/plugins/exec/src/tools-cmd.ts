// Command tool for the first tier: cmd_run, cmd_start, cmd_output, cmd_stop (06 Section 3.3 )
// Result text is as follows: Section 3.3, 4.4, 4.5: exit, when used, head-out, document change, intercept description; residual process is replaced by a sentence at the end of the combination cmd_start If you want.
import { isAbsolute, join, relative } from 'node:path';
import type { CommandRun, FsContext, Tool, ToolExecContext, ToolOutcome, ToolResultPart } from '@product/contracts';
import { id, integer, object, optional, string, type FileEffect, type Infer, type ToolCallFacts } from '@product/protocol';
import type { LocalFs } from './computer.js';
import { DEFAULT_TIMEOUT_SEC, MAX_TIMEOUT_SEC } from './command-run.js';
import { ExecToolError } from './errors.js';
import type { HeadAndTail } from './output.js';
import { fsContext, jsonSchemaFor, text, validateWith, type ToolDeps } from './tools-common.js';

const command = string({ minLength: 1, maxLength: 100_000 });
const cwd = string({ minLength: 1, maxLength: 4096 });

const runSchema = object({
  command, cwd: optional(cwd), timeoutSec: optional(integer({ min: 1, max: MAX_TIMEOUT_SEC })), stdin: optional(string({ maxLength: 1_048_576 })),
});
const startSchema = object({ command, cwd: optional(cwd), name: optional(string({ minLength: 1, maxLength: 64 })) });
const outputSchema = object({ processId: id('prc'), sinceOffset: optional(integer({ min: 0 })) });
const stopSchema = object({ processId: id('prc') });

const REAPED_HINT = (count: number): string => `命令结束后还有 ${count} 个进程在跑，已一并结束；要长期运行的程序（开发服务器、监听进程）请用 cmd_start 在后台起。`;
const SIGNAL_HINT = '要结束你自己起的后台进程，用 cmd_stop。';
const DENIED_VERB = { read: '读取', write: '写入', net: '联网访问', exec: '执行或发信号给' } as const;

/** Use curl, wget After download, give it to me directly.shell Run: for 05 downloadsFirst. */
function downloadsFirst(commandLine: string): boolean {
  return /\b(curl|wget)\b[^|;&\n]*\|\s*(sudo\s+)?(env\s+\S+\s+)*(ba|z|da|k)?sh\b/.test(commandLine);
}

function absoluteCwd(workspace: string, given: string | undefined): string | undefined {
  return given === undefined ? undefined : isAbsolute(given) ? given : join(workspace, given);
}

function shownPath(workspace: string, path: string): string {
  const inside = relative(workspace, path);
  return inside === '' || inside.startsWith('..') || isAbsolute(inside) ? path : inside;
}

function failed(error: unknown): ToolOutcome {
  if (error instanceof ExecToolError) {
    const lost = error.code === 'sandbox_wrapper_lost';
    const content: ToolResultPart[] = [text(error.message)];
    if (lost && error.output !== undefined) content.push({ kind: 'ref', blob: error.output, note: '失败前收到的输出' });
    return {
      // The packaging process is out of reach: the order may have been running, the file modified, the change could not be made without a snapshot; the other failures were nothing, nothing was done.
      ok: false, content, effectsComplete: !lost, error: { kind: error.code, message: error.message },
      ...(error.reaped === undefined || error.reaped === 0 ? {} : { reaped: error.reaped }),
      ...(error.leftovers === undefined || error.leftovers.length === 0 ? {} : { leftovers: [...error.leftovers] }),
    };
  }
  const message = error instanceof Error ? error.message : String(error);
  return { ok: false, content: [text(message)], effectsComplete: true, error: { kind: 'io_error', message } };
}

type Finished = Awaited<CommandRun['result']>;

function section(lines: string[], title: string, paths: string[], workspace: string): void {
  if (paths.length === 0) return;
  const shown = paths.slice(0, 20).map((path) => shownPath(workspace, path));
  lines.push(`${title} ${paths.length}：${shown.join('、')}${paths.length > 20 ? ' 等' : ''}`);
}

/** cmd_run.*/
export function formatCommandResult(input: { result: Finished; summary: HeadAndTail; workspace: string; cancelled: boolean }): string {
  const { result, summary, workspace } = input;
  const lines: string[] = [];
  if (input.cancelled) lines.push('命令被中止');
  else if (result.timedOut) lines.push('命令超时，已被结束');
  else if (result.signal !== null) lines.push(`命令被信号 ${result.signal} 结束`);
  else lines.push(`退出码：${result.exitCode ?? '无'}`);
  lines.push(`用时：${(result.durationMs / 1000).toFixed(1)} 秒`);
  const output = summary.truncated ? `${summary.head}\n…（中间省略 ${summary.omittedBytes} 字节，完整输出见附件）…\n${summary.tail}` : summary.head;
  lines.push(output === '' ? '输出：（无）' : `输出：\n${output}`);
  const { created, modified, deleted } = result.effects;
  if (created.length + modified.length + deleted.length > 0) {
    section(lines, '新建', created, workspace);
    section(lines, '修改', modified, workspace);
    section(lines, '删除', deleted, workspace);
  }
  if (!result.effects.complete) lines.push('（文件变化没有列全：改动太多，或碰到了 .git、node_modules 这类只计数的目录）');
  for (const denial of result.denials) {
    if (denial.target === 'unknown') lines.push(`系统沙箱可能拦下了一次操作，没能确定是哪个路径。`);
    else lines.push(`系统沙箱拦下了${DENIED_VERB[denial.op]} ${denial.target}。${denial.op === 'exec' ? SIGNAL_HINT : ''}`);
  }
  if (result.reaped > 0) lines.push(REAPED_HINT(result.reaped));
  if (result.leftovers.length > 0) lines.push(`有 ${result.leftovers.length} 个进程跑出了进程组，没有被结束：${result.leftovers.map((entry) => `${entry.pid} ${entry.command}`).join('；')}`);
  return lines.join('\n');
}

function effectsOfRun(effects: Finished['effects']): FileEffect[] {
  return [
    ...effects.created.map((path): FileEffect => ({ op: 'create', path })),
    ...effects.modified.map((path): FileEffect => ({ op: 'modify', path })),
    ...effects.deleted.map((path): FileEffect => ({ op: 'delete', path })),
  ];
}

function programFacts(name: string, args: { command: string; cwd?: string }, workspace: string, summary: string): ToolCallFacts {
  const where = absoluteCwd(workspace, args.cwd);
  return {
    tool: name, category: 'cmd', layer: 'fs', readOnly: false,
    program: { command: args.command, downloadsFirst: downloadsFirst(args.command), ...(where === undefined ? {} : { cwd: where }) },
    summary,
  };
}

const withHints = (base: string, hints: readonly string[]): string => (hints.length === 0 ? base : `${base}\n${hints.join('\n')}`);

export function commandTools(deps: ToolDeps, fs: LocalFs): Tool[] {
  const cmdRun: Tool<Infer<typeof runSchema>> = {
    name: 'cmd_run', title: '运行命令',
    description: withHints('在工作文件夹里用用户的 shell 运行一条命令，等它结束；返回退出码、输出（开头 4 KB 加结尾 12 KB）和文件变化。要长期运行的程序（开发服务器、监听进程）用 cmd_start。', deps.agentHints),
    inputSchema: jsonSchemaFor(runSchema, {
      command: '要运行的命令原文', cwd: '当前目录，默认工作文件夹', timeoutSec: `超时秒数，默认 ${DEFAULT_TIMEOUT_SEC}，最多 ${MAX_TIMEOUT_SEC}`,
      stdin: '写给命令标准输入的内容',
    }),
    category: 'cmd', layer: 'fs', readOnly: false, interrupt: 'abort',
    // Timeout for tool lines timeoutSec Go (06 Section 3.3: timeoutSec Add 10 seconds; not given timeoutSec;exact timeout by startCommand Press yourself.timeoutSec What?
    timeoutMs: (DEFAULT_TIMEOUT_SEC + 10) * 1000,
    timeoutFor: (args) => ((args.timeoutSec ?? DEFAULT_TIMEOUT_SEC) + 10) * 1000,
    validate: validateWith(runSchema),
    facts: (args, factsContext) => programFacts('cmd_run', args, factsContext.workspace, `运行命令：${args.command}`),
    summarize: (args) => `运行命令：${args.command}`,
    boundary: async (ctx) => (await deps.boundaryFor(ctx)).sandbox,
    execute: async (args, ctx) => runForeground(deps, fs, args, ctx),
  };

  const cmdStart: Tool<Infer<typeof startSchema>> = {
    name: 'cmd_start', title: '启动后台进程',
    description: withHints('在后台启动一个长期运行的进程（开发服务器一类），马上返回 processId；用 cmd_output 看输出，cmd_stop 结束。每个 Agent 最多 3 个。', deps.agentHints),
    inputSchema: jsonSchemaFor(startSchema, { command: '要运行的命令原文', cwd: '当前目录，默认工作文件夹', name: '给这个进程起的名字，默认取命令的第一个词' }),
    category: 'cmd', layer: 'fs', readOnly: false, interrupt: 'finish', timeoutMs: 10_000,
    validate: validateWith(startSchema),
    facts: (args, factsContext) => programFacts('cmd_start', args, factsContext.workspace, `启动后台进程：${args.command}`),
    summarize: (args) => `启动后台进程：${args.command}`,
    boundary: async (ctx) => (await deps.boundaryFor(ctx)).sandbox,
    execute: async (args, ctx) => {
      const name = args.name ?? (args.command.trim().split(/\s+/)[0] ?? 'process');
      try {
        const started = await fs.processes.start({ command: args.command, ...(args.cwd === undefined ? {} : { cwd: args.cwd }) }, name, fsContext(ctx, await deps.boundaryFor(ctx)));
        return {
          ok: true, effectsComplete: false,
          content: [text(`已在后台启动「${name}」，processId：${started.processId}。用 cmd_output 看输出，cmd_stop 结束。`)],
        };
      } catch (error) {
        return failed(error);
      }
    },
  };

  const cmdOutput: Tool<Infer<typeof outputSchema>> = {
    name: 'cmd_output', title: '看后台进程输出',
    description: '看自己起的后台进程最近的输出和状态；sinceOffset 是上次返回的 nextOffset（默认 0，从头）。',
    inputSchema: jsonSchemaFor(outputSchema, { processId: 'cmd_start 返回的 processId', sinceOffset: '从进程启动起累计的输出字节数，默认 0' }),
    category: 'internal', layer: 'fs', readOnly: true, pollable: true, interrupt: 'finish', timeoutMs: 10_000,
    validate: validateWith(outputSchema),
    facts: (args) => ({ tool: 'cmd_output', category: 'internal', layer: 'fs', readOnly: true, summary: `查看后台进程输出：${args.processId}` }),
    summarize: (args) => `查看后台进程输出：${args.processId}`,
    execute: (args, ctx) => {
      const read = fs.processes.read(ctx.agentId, args.processId, args.sinceOffset ?? 0);
      if (read === undefined) return Promise.resolve(notFound(args.processId));
      const status = read.running ? '仍在运行' : `已退出（退出码 ${read.exitCode ?? '无'}${read.signal === null || read.signal === undefined ? '' : `，信号 ${read.signal}`}）`;
      const lines = [read.text === '' ? '（这一段没有新输出）' : read.text, `状态：${status}；这段从 ${read.startOffset} 到 ${read.nextOffset}，下次从 sinceOffset=${read.nextOffset} 接着看`];
      if (read.missedBytes > 0) lines.push(`（早先的 ${read.missedBytes} 字节已经不在内存里，没有给你）`);
      return Promise.resolve({ ok: true, content: [text(lines.join('\n'))], effectsComplete: true, ...(read.exitCode === undefined || read.exitCode === null ? {} : { exitCode: read.exitCode }) });
    },
  };

  const cmdStop: Tool<Infer<typeof stopSchema>> = {
    name: 'cmd_stop', title: '结束后台进程',
    description: '结束自己用 cmd_start 起的后台进程（先请它退出，不行再强杀）。别的进程、已经退出的、认不出的都按“没有这个进程”处理。',
    inputSchema: jsonSchemaFor(stopSchema, { processId: 'cmd_start 返回的 processId' }),
    category: 'internal', layer: 'fs', readOnly: false, interrupt: 'finish', timeoutMs: 10_000,
    validate: validateWith(stopSchema),
    facts: (args) => ({ tool: 'cmd_stop', category: 'internal', layer: 'fs', readOnly: false, summary: `结束后台进程：${args.processId}` }),
    summarize: (args) => `结束后台进程：${args.processId}`,
    execute: async (args, ctx) => {
      const stopped = await fs.processes.stop(ctx.agentId, args.processId);
      if (stopped === undefined) return notFound(args.processId);
      const how = { no: '它已经自己退出了', graceful: '已正常结束', forced: '没有响应，已强制结束' }[stopped.killed];
      const lines = [`${how}（退出码 ${stopped.exitCode ?? '无'}${stopped.signal === null ? '' : `，信号 ${stopped.signal}`}）`];
      if (stopped.leftovers.length > 0) lines.push(`有 ${stopped.leftovers.length} 个进程跑出了进程组，没有被结束：${stopped.leftovers.map((entry) => `${entry.pid} ${entry.command}`).join('；')}`);
      return { ok: true, content: [text(lines.join('\n'))], effectsComplete: true, ...(stopped.leftovers.length > 0 ? { leftovers: stopped.leftovers } : {}) };
    },
  };

  return [cmdRun, cmdStart, cmdOutput, cmdStop];
}

function notFound(processId: string): ToolOutcome {
  const message = `没有这个后台进程：${processId}`;
  return { ok: false, content: [text(message)], effectsComplete: true, error: { kind: 'not_found', message } };
}

async function runForeground(deps: ToolDeps, fs: LocalFs, args: Infer<typeof runSchema>, ctx: ToolExecContext): Promise<ToolOutcome> {
  const fsCtx: FsContext = fsContext(ctx, await deps.boundaryFor(ctx));
  let started;
  try {
    started = await fs.runForeground({
      command: args.command, ...(args.cwd === undefined ? {} : { cwd: args.cwd }),
      ...(args.timeoutSec === undefined ? {} : { timeoutSec: args.timeoutSec }), ...(args.stdin === undefined ? {} : { stdin: args.stdin }),
    }, fsCtx);
  } catch (error) {
    return failed(error);
  }
  const run = started.run;
  const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };
  const pump = (async (): Promise<void> => {
    for await (const chunk of run.output) ctx.emitOutput(chunk.stream, decoders[chunk.stream].decode(chunk.bytes, { stream: true }));
  })();
  const stopOnAbort = (): void => {
    // Different: the result of the cessation is run.result Bring it back. We're waiting for it down there.
    void run.stop();
  };
  if (ctx.signal.aborted) stopOnAbort();
  ctx.signal.addEventListener('abort', stopOnAbort, { once: true });
  try {
    const [result, summary] = await Promise.all([run.result, started.summary, pump]);
    const cancelled = ctx.signal.aborted;
    const content: ToolResultPart[] = [text(formatCommandResult({ result, summary, workspace: ctx.workspace, cancelled }))];
    if (summary.truncated) content.push({ kind: 'ref', blob: result.outputRef, note: '这条命令的完整输出' });
    const sandboxDenied = result.denials.length > 0 ? await deps.reportDenials(ctx, result.denials) : undefined;
    const base = {
      content, effects: effectsOfRun(result.effects), effectsComplete: result.effects.complete,
      ...(result.networkHosts.length > 0 ? { netHosts: result.networkHosts } : {}),
      ...(result.exitCode === null ? {} : { exitCode: result.exitCode }),
      ...(sandboxDenied === undefined ? {} : { sandboxDenied }),
      // The original is taken from the results of this operation and the pipe is written in.tool.call_finished, tool.call_failed;0, empty (04 Section 5.7)
      ...(result.reaped > 0 ? { reaped: result.reaped } : {}),
      ...(result.leftovers.length > 0 ? { leftovers: result.leftovers } : {}),
    };
    if (cancelled) return { ok: false, ...base, error: { kind: 'cancelled', message: '命令被中止' } };
    if (result.timedOut) return { ok: false, ...base, error: { kind: 'timeout', message: `命令超过 ${args.timeoutSec ?? DEFAULT_TIMEOUT_SEC} 秒，已被结束` } };
    return { ok: true, ...base };
  } catch (error) {
    return failed(error);
  } finally {
    ctx.signal.removeEventListener('abort', stopOnAbort);
  }
}
