// Implementation of environmental writing events (06 Section 4.4, 10): the use of commands and document tools sandbox.denied Back-office process computer.process_started / process_exited,
// Sweeped to this token before startup secret.leak_blocked (06 Section 4.5, step 0)
// The entry point for the incident was stamped by the kernel's press box.Journal (producers- Yes.exec The module recognizes builtin.exec This source.
// The start and exit of the back-office process is ordered to run synchronized reports (P.S.)ProcessReporter It's synchronized.exited Not before started Set the wheel.
import type { Clock, DenialRecord, IdGenerator, Journal, LaunchRequest, Logger } from '@product/contracts';
import type { ActorRef, AgentId, AssignmentId, EventDraft, ProcessId, Seq, TaskId, ToolCallId } from '@product/protocol';
import type { ProcessReporter } from '../processes.js';
import { readStartedMarker } from '../sandbox/marker.js';
import { fieldPath, type TokenField } from '../sandbox/token-scan.js';

const ACTOR: ActorRef = Object.freeze({ kind: 'system', module: 'exec' });
/** Wait"Started"Marks the target's process number:The packaging process is written at the moment of the target.,Usually in a few hundred milliseconds.. */
const MARKER_WAIT_MS = 50;
const DEFAULT_MARKER_TRIES = 40;

const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The intercept records are posted on every call: the context in which the tool is executed and the context in which the command is operated is satisfied.*/
export interface DenialContext { rootTaskId: TaskId; agentId: AgentId; toolCallId: ToolCallId; assignmentId?: AssignmentId }

export interface ExecEventsDeps {
  journal: Pick<Journal, 'append'>;
  ids: IdGenerator;
  clock: Clock;
  log: Logger;
  /** Real path to the data directory: marked at <Data directory>/exec/runs/<runId>/started.json. */
  dataDir: string;
  /** Number of times (50 milliseconds at each time, no longer waiting after the last time) for the mark, default 40; in the undisclosed test, 1.*/
  markerTries?: number;
  /** The stopped reading settings exec.denyRead Which one of those strips is the same as it was written in the settings; the assembly place is set by the current setup ratio.*/
  denyReadEntry?(target: string): string | undefined;
}

export class ExecEvents {
  readonly #deps: ExecEventsDeps;
  readonly #owners = new Map<ProcessId, { agentId: AgentId; toolCallId: ToolCallId }>();
  #queue: Promise<void> = Promise.resolve();

  constructor(deps: ExecEventsDeps) {
    this.#deps = deps;
  }

  /** ToolDeps.reportDenials: one for each record sandbox.denied, return the serial numbers of the articles. It cannot be written in the log. It is empty: there is no application without a record, and the results of the order are returned as usual.*/
  async reportDenials(ctx: DenialContext, records: DenialRecord[]): Promise<Seq[]> {
    if (records.length === 0) return [];
    try {
      return (await this.#deps.journal.append(this.#denialDrafts(ctx, records, false))).map((envelope) => envelope.seq);
    } catch (error) {
      this.#deps.log.error('没能写下 sandbox.denied，这次拦截不转成申请', { reason: describe(error), count: records.length });
      return [];
    }
  }

  /**
 * The results are a record of the interceptions that arrived later (Section 4.4): only sandbox.denied- What?late: true Not the results of that tool, not the applications.
 * Line up in the same row and keep the sequence of events in the backstage; not just logs.
*/
  reportLate(ctx: DenialContext, records: DenialRecord[]): void {
    if (records.length === 0) return;
    this.#enqueue(async () => {
      await this.#deps.journal.append(this.#denialDrafts(ctx, records, true));
    }, 'sandbox.denied（迟到的）');
  }

  /**
 * Launcher 0 steps to this product token (06 Section 4.5): Write one at each location secret.leak_blocked, write only position (env."Variance name", argv[<serial> ], not worth.
 * Before you refuse, it's in the record ahead of the call failure; it can't just be a log, it doesn't start.
*/
  async reportLeak(subject: LaunchRequest['subject'], fields: readonly TokenField[]): Promise<void> {
    if (fields.length === 0) return;
    const at = this.#deps.clock.now();
    const agentId = subject.kind === 'tool_call' || subject.kind === 'fs_worker' ? subject.agentId : undefined;
    const corr = subject.kind === 'tool_call' ? { corr: subject.toolCallId } : {};
    const drafts = fields.map((field): EventDraft<'secret.leak_blocked'> => ({
      type: 'secret.leak_blocked', provenance: 'observed', actor: ACTOR, scope: agentId === undefined ? {} : { agentId }, ...corr,
      data: { outlet: 'child_env', kind: 'product_token', producer: 'exec', fieldPath: fieldPath(field), count: 1, firstAt: at },
    }));
    try {
      await this.#deps.journal.append(drafts);
    } catch (error) {
      this.#deps.log.error('没能写下 secret.leak_blocked；进程照样没有启动', { reason: describe(error), count: drafts.length });
    }
  }

  #denialDrafts(ctx: DenialContext, records: DenialRecord[], late: boolean): EventDraft<'sandbox.denied'>[] {
    return records.map((record): EventDraft<'sandbox.denied'> => {
      const target = record.target === '' ? 'unknown' : record.target;
      const entry = record.op === 'read' ? this.#deps.denyReadEntry?.(target) : undefined;
      return {
        type: 'sandbox.denied', provenance: 'observed', actor: ACTOR,
        scope: { rootTaskId: ctx.rootTaskId, agentId: ctx.agentId, ...(ctx.assignmentId === undefined ? {} : { assignmentId: ctx.assignmentId }) }, corr: ctx.toolCallId,
        data: {
          denialId: this.#deps.ids.next('dny'), subject: { kind: 'tool_call', toolCallId: ctx.toolCallId, agentId: ctx.agentId },
          op: record.op, target, detectedBy: record.via === 'os_log' ? 'os_report' : 'exit_status', held: false,
          ...(late ? { late: true } : {}), ...(entry === undefined ? {} : { denyReadEntry: entry }),
        },
      };
    });
  }

  /** Catch.LocalFsDeps.reporter. */
  readonly reporter: ProcessReporter = {
    started: (info) => {
      this.#owners.set(info.processId, { agentId: info.agentId, toolCallId: info.toolCallId });
      this.#enqueue(async () => {
        const pid = await this.#targetPid(info.runId);
        const draft: EventDraft<'computer.process_started'> = {
          type: 'computer.process_started', provenance: 'observed', actor: ACTOR, scope: { agentId: info.agentId }, corr: info.toolCallId,
          data: { processId: info.processId, agentId: info.agentId, toolCallId: info.toolCallId, runId: info.runId, name: info.name, command: info.command, pid, sandbox: info.sandbox },
        };
        await this.#deps.journal.append([draft]);
      }, 'computer.process_started');
    },
    exited: (info) => {
      const owner = this.#owners.get(info.processId);
      this.#owners.delete(info.processId);
      this.#enqueue(async () => {
        const draft: EventDraft<'computer.process_exited'> = {
          type: 'computer.process_exited', provenance: 'observed', actor: ACTOR,
          scope: owner === undefined ? {} : { agentId: owner.agentId }, ...(owner === undefined ? {} : { corr: owner.toolCallId }),
          data: {
            processId: info.processId, exitCode: info.exitCode, signal: info.signal, reason: info.reason, output: info.output,
            ...(info.leftovers.length > 0 ? { leftovers: info.leftovers } : {}), ...(info.reaped > 0 ? { reaped: info.reaped } : {}),
          },
        };
        await this.#deps.journal.append([draft]);
      }, 'computer.process_exited');
    },
  };

  /** The test and stop: until the current events are finished.*/
  idle(): Promise<void> {
    return this.#queue;
  }

  #enqueue(task: () => Promise<void>, what: string): void {
    this.#queue = this.#queue.then(task).catch((error: unknown) => {
      this.#deps.log.error(`没能写下 ${what}`, { reason: describe(error) });
    });
  }

  /** Process numbers in tags; not enough to fill 0 (process is over and directory decoded), pid It's a variable field. Only a extrapolation.volatile. */
  async #targetPid(runId: Parameters<typeof readStartedMarker>[1]): Promise<number> {
    const tries = this.#deps.markerTries ?? DEFAULT_MARKER_TRIES;
    for (let attempt = 0; attempt < tries; attempt += 1) {
      const found = await readStartedMarker(this.#deps.dataDir, runId);
      if (found.state === 'ok') return found.marker.pid;
      if (attempt + 1 < tries) await this.#deps.clock.sleep(MARKER_WAIT_MS, new AbortController().signal);
    }
    return 0;
  }
}
