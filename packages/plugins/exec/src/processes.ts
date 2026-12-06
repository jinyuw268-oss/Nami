// 后台进程（06 第 3.3、3.4 节“后台进程”）：每个 Agent 最多 3 个同时在跑；输出在内存里只留最后 1 MB（完整的由命令运行存进大块内容）；
// cmd_stop 只认这个 Agent 自己起的（别人的、认不出的一律 not_found，不泄露别人的进程是否存在）；委派结束时一并结束。
// 开始和退出交给 ProcessReporter（装配处接到 computer.process_started / computer.process_exited，保证“停止后不再动”可以核对）。
import type { CommandRun, CommandSpec, FsContext, IdGenerator } from '@product/contracts';
import type { AgentId, BlobRef, ProcessId, RunId, ToolCallId } from '@product/protocol';
import { startCommand, type CommandRunDeps, type StartedCommand } from './command-run.js';
import { ExecToolError } from './errors.js';
import { BACKGROUND_OUTPUT_BYTES, OutputWindow } from './output.js';

export const MAX_BACKGROUND_PER_AGENT = 3;
/** 已退出的进程每个 Agent 留最近几个，让 cmd_output 还能读到最后的输出和退出码。 */
const KEEP_EXITED_PER_AGENT = 10;

export type ProcessExitReason = 'exited' | 'stopped' | 'assignment_ended' | 'service_restart';

export interface ProcessReporter {
  started(info: { processId: ProcessId; agentId: AgentId; toolCallId: ToolCallId; runId: RunId; name: string; command: string; sandbox: 'enforce' | 'none' }): void;
  exited(info: {
    processId: ProcessId; exitCode: number | null; signal: string | null; reason: ProcessExitReason; output: BlobRef;
    leftovers: { pid: number; command: string }[]; reaped: number;
  }): void;
}

interface Entry {
  processId: ProcessId;
  agentId: AgentId;
  name: string;
  run: CommandRun;
  window: OutputWindow;
  reason: ProcessExitReason | undefined;
  ended: { exitCode: number | null; signal: string | null; leftovers: { pid: number; command: string }[] } | undefined;
}

export interface ProcessOutput {
  text: string;
  startOffset: number;
  nextOffset: number;
  missedBytes: number;
  running: boolean;
  exitCode: number | null | undefined;
  signal: string | null | undefined;
}

export interface StopOutcome {
  exitCode: number | null;
  signal: string | null;
  /** 进程在调用前已自己退出时为 'no'；否则取包装进程报的 killed（CommandRun.result.killed）。 */
  killed: 'no' | 'graceful' | 'forced';
  leftovers: { pid: number; command: string }[];
}

export class BackgroundProcesses {
  readonly #deps: CommandRunDeps;
  readonly #reporter: ProcessReporter;
  readonly #ids: IdGenerator;
  readonly #entries = new Map<ProcessId, Entry>();
  /** 正在启动、还没登记的个数：并发的两次 cmd_start 不能一起越过上限。 */
  readonly #starting = new Map<AgentId, number>();

  constructor(deps: CommandRunDeps, reporter: ProcessReporter, ids: IdGenerator) {
    this.#deps = deps;
    this.#reporter = reporter;
    this.#ids = ids;
  }

  runningCount(agentId: AgentId): number {
    let count = 0;
    for (const entry of this.#entries.values()) if (entry.agentId === agentId && entry.ended === undefined) count += 1;
    return count + (this.#starting.get(agentId) ?? 0);
  }

  async start(spec: CommandSpec, name: string, context: FsContext): Promise<{ processId: ProcessId; runId: RunId; run: CommandRun }> {
    if (this.runningCount(context.agentId) >= MAX_BACKGROUND_PER_AGENT) {
      throw new ExecToolError('process_limit', `每个 Agent 最多同时有 ${MAX_BACKGROUND_PER_AGENT} 个后台进程；先用 cmd_stop 结束不用的`);
    }
    this.#starting.set(context.agentId, (this.#starting.get(context.agentId) ?? 0) + 1);
    let started: StartedCommand;
    try {
      started = await startCommand(this.#deps, spec, context, { background: true });
    } finally {
      this.#starting.set(context.agentId, (this.#starting.get(context.agentId) ?? 1) - 1);
    }
    const processId: ProcessId = this.#ids.next('prc');
    const entry: Entry = { processId, agentId: context.agentId, name, run: started.run, window: new OutputWindow(BACKGROUND_OUTPUT_BYTES), reason: undefined, ended: undefined };
    this.#entries.set(processId, entry);
    this.#reporter.started({
      processId, agentId: context.agentId, toolCallId: context.toolCallId, runId: started.run.runId, name, command: spec.command, sandbox: context.boundary.sandbox,
    });
    // 不等：输出在后台一边到一边进窗口，读的人随时按偏移取
    void (async () => { for await (const part of started.run.output) entry.window.append(part.bytes); })();
    // 不等：进程什么时候退出由它自己定，退出时登记结果、写 exited
    void started.run.result.then((result) => {
      entry.ended = result;
      this.#reporter.exited({
        processId, exitCode: result.exitCode, signal: result.signal, reason: entry.reason ?? 'exited', output: result.outputRef,
        leftovers: result.leftovers, reaped: result.reaped,
      });
      this.#trim(context.agentId);
    }, (error: unknown) => {
      // 进程起来后才发现启动失败（沙箱规则没编译过）：没有退出码和输出引用，把原因写进窗口让 cmd_output 看得到，按“已退出”收尾
      entry.window.append(new TextEncoder().encode(`启动失败：${error instanceof Error ? error.message : String(error)}\n`));
      entry.ended = { exitCode: null, signal: null, leftovers: [] };
      if (error instanceof ExecToolError && error.output !== undefined) {
        this.#reporter.exited({
          processId, exitCode: null, signal: null, reason: entry.reason ?? 'exited', output: error.output, leftovers: [], reaped: 0,
        });
      }
      this.#trim(context.agentId);
    });
    return { processId, runId: started.run.runId, run: started.run };
  }

  /** 这个 Agent 自己的进程才读得到；别人的、认不出的返回 undefined（cmd_output 报 not_found）。 */
  read(agentId: AgentId, processId: ProcessId, sinceOffset: number): ProcessOutput | undefined {
    const entry = this.#own(agentId, processId);
    if (entry === undefined) return undefined;
    const running = entry.ended === undefined;
    const part = entry.window.readText(sinceOffset, { final: !running });
    return { ...part, running, exitCode: entry.ended?.exitCode, signal: entry.ended?.signal };
  }

  /** 只停这个 Agent 自己起的进程；别人的、认不出的返回 undefined（cmd_stop 报 not_found）。 */
  async stop(agentId: AgentId, processId: ProcessId, reason: ProcessExitReason = 'stopped'): Promise<StopOutcome | undefined> {
    const entry = this.#own(agentId, processId);
    if (entry === undefined) return undefined;
    if (entry.ended === undefined) {
      entry.reason = reason;
      await entry.run.stop();
    } else {
      return { exitCode: entry.ended.exitCode, signal: entry.ended.signal, killed: 'no', leftovers: entry.ended.leftovers };
    }
    // 停的过程中发现启动失败：没有退出码，当作自己退出了
    let result: Awaited<CommandRun['result']>;
    try {
      result = await entry.run.result;
    } catch (error) {
      if (!(error instanceof ExecToolError)) throw error;
      return { exitCode: null, signal: null, killed: 'no', leftovers: [] };
    }
    // 取包装进程报的 killed；契约里它是可选的，没有时才按信号推断
    const killed = result.killed ?? (result.signal === 'SIGKILL' ? 'forced' : 'graceful');
    return { exitCode: result.exitCode, signal: result.signal, killed, leftovers: result.leftovers };
  }

  /** 委派结束、停止时：这个 Agent 还在跑的后台进程全部结束（06 第 3.4 节）。 */
  async endAll(agentId: AgentId, reason: ProcessExitReason = 'assignment_ended'): Promise<number> {
    const running = [...this.#entries.values()].filter((entry) => entry.agentId === agentId && entry.ended === undefined);
    await Promise.all(running.map((entry) => this.stop(agentId, entry.processId, reason)));
    return running.length;
  }

  /** 服务停下时：所有 Agent 还在跑的后台进程全部结束；返回结束了几个。 */
  async endEverything(reason: ProcessExitReason = 'service_restart'): Promise<number> {
    const agents = new Set([...this.#entries.values()].filter((entry) => entry.ended === undefined).map((entry) => entry.agentId));
    let count = 0;
    for (const agentId of agents) count += await this.endAll(agentId, reason);
    return count;
  }

  #own(agentId: AgentId, processId: ProcessId): Entry | undefined {
    const entry = this.#entries.get(processId);
    return entry !== undefined && entry.agentId === agentId ? entry : undefined;
  }

  #trim(agentId: AgentId): void {
    const exited = [...this.#entries.values()].filter((entry) => entry.agentId === agentId && entry.ended !== undefined);
    for (const entry of exited.slice(0, Math.max(0, exited.length - KEEP_EXITED_PER_AGENT))) this.#entries.delete(entry.processId);
  }
}
