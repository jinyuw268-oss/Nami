// Backstage process (06 Section 3.3,3.4 "backstage process"): Each Agent Up to 3 running simultaneously; output only 1 last in memory MB (full command-run to large pieces);
// cmd_stop That's all.Agent I'm not sure I know who I am.not_found, without disclosing whether the process of another person exists; end at the end of the assignment.
// Start and exit to hand over ProcessReporter (Consortment received)computer.process_started / computer.process_exited I'll check it out.
import type { CommandRun, CommandSpec, FsContext, IdGenerator } from '@product/contracts';
import type { AgentId, BlobRef, ProcessId, RunId, ToolCallId } from '@product/protocol';
import { startCommand, type CommandRunDeps, type StartedCommand } from './command-run.js';
import { ExecToolError } from './errors.js';
import { BACKGROUND_OUTPUT_BYTES, OutputWindow } from './output.js';

export const MAX_BACKGROUND_PER_AGENT = 3;
/** Process exited Agent Leave the nearest few, Jean.cmd_output And read the final output and exit code.*/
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
  /** Process exited before call 'no';or if not, the packaging process killed (CommandRun.result.killed). */
  killed: 'no' | 'graceful' | 'forced';
  leftovers: { pid: number; command: string }[];
}

export class BackgroundProcesses {
  readonly #deps: CommandRunDeps;
  readonly #reporter: ProcessReporter;
  readonly #ids: IdGenerator;
  readonly #entries = new Map<ProcessId, Entry>();
  /** Launching, unregistered: two simultaneouss cmd_start We can't cross the ceiling together.*/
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
    // Different: Output is on the backstage side to side, and the reader is always given a offset.
    void (async () => { for await (const part of started.run.output) entry.window.append(part.bytes); })();
    // The process is to be decided by the process itself, the results registered at the time of withdrawal, and the written results exited
    void started.run.result.then((result) => {
      entry.ended = result;
      this.#reporter.exited({
        processId, exitCode: result.exitCode, signal: result.signal, reason: entry.reason ?? 'exited', output: result.outputRef,
        leftovers: result.leftovers, reaped: result.reaped,
      });
      this.#trim(context.agentId);
    }, (error: unknown) => {
      // Processes get up and start failed (the sandbox rule is not compiled): no exit code and output reference, and cause is written in the window to allow cmd_output I can see it. Press "out."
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

  /** This.Agent You read your own process; others, you don't recognize it.undefined (cmd_output Report not_found). */
  read(agentId: AgentId, processId: ProcessId, sinceOffset: number): ProcessOutput | undefined {
    const entry = this.#own(agentId, processId);
    if (entry === undefined) return undefined;
    const running = entry.ended === undefined;
    const part = entry.window.readText(sinceOffset, { final: !running });
    return { ...part, running, exitCode: entry.ended?.exitCode, signal: entry.ended?.signal };
  }

  /** That's all.Agent The process you set up; the return of others, unrecognized.undefined (cmd_stop Report not_found). */
  async stop(agentId: AgentId, processId: ProcessId, reason: ProcessExitReason = 'stopped'): Promise<StopOutcome | undefined> {
    const entry = this.#own(agentId, processId);
    if (entry === undefined) return undefined;
    if (entry.ended === undefined) {
      entry.reason = reason;
      await entry.run.stop();
    } else {
      return { exitCode: entry.ended.exitCode, signal: entry.ended.signal, killed: 'no', leftovers: entry.ended.leftovers };
    }
    // The stop was followed by a startup failure: no exit code, as self-exit
    let result: Awaited<CommandRun['result']>;
    try {
      result = await entry.run.result;
    } catch (error) {
      if (!(error instanceof ExecToolError)) throw error;
      return { exitCode: null, signal: null, killed: 'no', leftovers: [] };
    }
    // From the packing process killed; in the contract it is optional, and sometimes it's based on a signal.
    const killed = result.killed ?? (result.signal === 'SIGKILL' ? 'forced' : 'graceful');
    return { exitCode: result.exitCode, signal: result.signal, killed, leftovers: result.leftovers };
  }

  /** Mandate terminated, stop: this Agent The running backstage process is over (06 Section 3.4).*/
  async endAll(agentId: AgentId, reason: ProcessExitReason = 'assignment_ended'): Promise<number> {
    const running = [...this.#entries.values()].filter((entry) => entry.agentId === agentId && entry.ended === undefined);
    await Promise.all(running.map((entry) => this.stop(agentId, entry.processId, reason)));
    return running.length;
  }

  /** Service stop: All Agent All the running backstage processes are over; a few returns are over.*/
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
