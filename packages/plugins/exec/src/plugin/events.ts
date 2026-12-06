// 执行环境写的事件（06 第 4.4、10 节）：命令和文件工具的 sandbox.denied、后台进程的 computer.process_started / process_exited，
// 启动前扫到本产品令牌时的 secret.leak_blocked（06 第 4.5 节第 0 步）。
// 写事件的入口是内核按本插件盖好章的 Journal（producers 里的 exec 模块认的是 builtin.exec 这个来源）。
// 后台进程的开始和退出由命令运行同步地报（ProcessReporter 是同步的），这里排成一条队依次写，保证 exited 不会先于 started 落盘。
import type { Clock, DenialRecord, IdGenerator, Journal, LaunchRequest, Logger } from '@product/contracts';
import type { ActorRef, AgentId, AssignmentId, EventDraft, ProcessId, Seq, TaskId, ToolCallId } from '@product/protocol';
import type { ProcessReporter } from '../processes.js';
import { readStartedMarker } from '../sandbox/marker.js';
import { fieldPath, type TokenField } from '../sandbox/token-scan.js';

const ACTOR: ActorRef = Object.freeze({ kind: 'system', module: 'exec' });
/** 等“已启动”标记出现拿目标的进程号：包装进程在起目标的那一刻写，一般几十毫秒内就有。 */
const MARKER_WAIT_MS = 50;
const DEFAULT_MARKER_TRIES = 40;

const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** 拦截记录挂在哪次调用上：工具的执行上下文和命令运行的上下文都满足它。 */
export interface DenialContext { rootTaskId: TaskId; agentId: AgentId; toolCallId: ToolCallId; assignmentId?: AssignmentId }

export interface ExecEventsDeps {
  journal: Pick<Journal, 'append'>;
  ids: IdGenerator;
  clock: Clock;
  log: Logger;
  /** 数据目录的真实路径：标记在 <数据目录>/exec/runs/<runId>/started.json。 */
  dataDir: string;
  /** 等标记的次数（每次隔 50 毫秒，最后一次之后不再等），默认 40；时钟不走的测试里给 1。 */
  markerTries?: number;
  /** 被拦的读落在设置 exec.denyRead 的哪一条里，给设置里写的原样；装配处按当下的设置比。不给就不填。 */
  denyReadEntry?(target: string): string | undefined;
}

export class ExecEvents {
  readonly #deps: ExecEventsDeps;
  readonly #owners = new Map<ProcessId, { agentId: AgentId; toolCallId: ToolCallId }>();
  #queue: Promise<void> = Promise.resolve();

  constructor(deps: ExecEventsDeps) {
    this.#deps = deps;
  }

  /** ToolDeps.reportDenials：每条记录写一个 sandbox.denied，返回各条的序号。写不成只记日志、返回空：没有记录就没有申请可发，命令的结果照常交回。 */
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
 * 结果定下以后才到的拦截记录（06 第 4.4 节）：只写 sandbox.denied、标 late: true，不进那次工具结果，也不转成申请。
 * 排在同一条队里写，和后台进程的事件保持先后；写不成只记日志。
*/
  reportLate(ctx: DenialContext, records: DenialRecord[]): void {
    if (records.length === 0) return;
    this.#enqueue(async () => {
      await this.#deps.journal.append(this.#denialDrafts(ctx, records, true));
    }, 'sandbox.denied（迟到的）');
  }

  /**
 * 启动器第 0 步扫到本产品的令牌（06 第 4.5 节）：每一处写一条 secret.leak_blocked，只写位置（env.<变量名>、argv[<序号>]），不写值。
 * 在拒绝之前写完，记录里它排在那次调用的失败前面；写不成只记日志，不挡“不启动”。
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

  /** 接到 LocalFsDeps.reporter。 */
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

  /** 测试和停止时用：等到目前排着的事件都写完。 */
  idle(): Promise<void> {
    return this.#queue;
  }

  #enqueue(task: () => Promise<void>, what: string): void {
    this.#queue = this.#queue.then(task).catch((error: unknown) => {
      this.#deps.log.error(`没能写下 ${what}`, { reason: describe(error) });
    });
  }

  /** 标记里的进程号；等不到（进程已结束、运行目录已删）填 0，pid 是易变字段，只列进推算的 volatile。 */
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
