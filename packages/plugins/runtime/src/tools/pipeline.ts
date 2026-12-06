// 八步工具管线（04 第 5.3 节）：登记 → 判定 → 审批 → 资源 → 开始 → 执行 → 结束 → 回填。同一批按顺序一个接一个执行（第 3.3 节），
// 任何一个被拒绝或失败，后面的都写 tool.call_rejected（by: skipped）。等审批没有期限，Agent 一直占着位子。
// 等审批时也看停止信号：本机服务要停时不再等，这条和同一批后面的都不写，审批原样留着，下次启动由恢复照 01 第 9.1 节补（同被强杀）。
import type {
  AppendOptions, ApprovalOutcome, BlobStore, Clock, ExecToolErrorCode, IdGenerator, Journal, Logger, PolicyEngine, SecretRedactor, Tool,
  ToolCallBatchContext, ToolCallPipeline, ToolExecContext, ToolOutcome, ToolResultPart,
} from '@product/contracts';
import type { ApprovalId, LeaseId, ModelCallId, ReapedLeftovers, SandboxDeniedData, Seq, ToolCallId, ToolCallRejectedData } from '@product/protocol';
import { utf8Bytes } from '../digest.js';
import { backfill, resultText, type BackfillItem, type CallEnd } from './backfill.js';
import { failed, finished, rejected, started, type CallScope } from './events.js';
import { executeTool, INTERRUPT_GRACE_MS, serviceStopping, stopReasonOf, type ExecEnd } from './execute.js';
import { OutputWriter } from './output.js';
import { registerBatch, type Registered, type RegisterDeps } from './register.js';
import { denialReason, notApprovedNote, retriedNote, type NotApproved } from './sandbox-retry.js';
import type { ToolOrigin } from './registry.js';
import type { LoopCall } from '../loop-guard/index.js';

/**
 * 一个调用走完时交给循环的信息：打转检测（04 第 4.7 节）和 yield（第 3.5 节）用。status、resultText 的含义同 LoopCall：
 * resultText 是裁剪之前的完整结果文字，失败的是错误信息。outcome 只在开始后被打断或抛出时有（同 tool.call_failed.outcome），
 * by 只在没执行就被拒时有（同 tool.call_rejected.by）；循环照这两个报 StopOutcome。本机服务要停时没写就放下的
 * 是 not_run，两个都不带，循环报 not_started。
*/
export interface SettledCall {
  toolCallId: ToolCallId; tool: string; argsHash: string; status: LoopCall['status'];
  resultText?: string; pollable?: boolean; yield?: ToolOutcome['yield'];
  outcome?: 'not_done' | 'partial' | 'unknown'; by?: ToolCallRejectedData['by'];
}

const denied = (o: ToolOutcome): { sandboxDenied?: Seq[] } => (o.sandboxDenied === undefined || o.sandboxDenied.length === 0 ? {} : { sandboxDenied: o.sandboxDenied });

/** 04 第 5.7 节：reaped 为 0、leftovers 为空时不写。 */
const reapedOf = (o: ReapedLeftovers): ReapedLeftovers => ({
  ...(o.reaped === undefined || o.reaped === 0 ? {} : { reaped: o.reaped }),
  ...(o.leftovers === undefined || o.leftovers.length === 0 ? {} : { leftovers: o.leftovers }),
});

const NOT_RUN_CAUSES: ReadonlySet<string> = new Set(['stop', 'takeover', 'urgent_instruction']);

/**
 * 工具报的错误里做没做不知道的，和给模型的第一行（04 第 5.5、5.7 节）：命令起来以后包装进程中途没了，可能已经运行
 * （06 第 4.5 节第 5 步）。tool.call_failed 加写 outcome: 'unknown'，改动照工具报的写。
*/
const UNKNOWN_OUTCOME: ReadonlyMap<string, string> = new Map<ExecToolErrorCode, string>([['sandbox_wrapper_lost', '命令可能已经运行，结果未知']]);

function settledStatus(end: CallEnd): LoopCall['status'] {
  if (end.kind === 'abandoned') return 'not_run';
  if (end.kind === 'rejected') return end.by === 'policy' || end.by === 'user' ? 'rejected' : 'not_run';
  if (end.kind === 'failed') return end.cause !== undefined && NOT_RUN_CAUSES.has(end.cause) ? 'not_run' : 'failed';
  return end.ok ? 'ok' : 'failed';
}

/**
 * 暂停先作废审批、再让循环停在两步之间（04b 第 10 节）。作废结果先到时停止信号还没发出，
 * stopReasonOf 会落成默认的 stop；记录里的 abortReason 才是 paused，没开始的调用要按它写 by。
 */
async function rejectBy(
  journal: PipelineDeps['journal'], outcome: ApprovalOutcome, stopBy: () => ToolCallRejectedData['by'],
): Promise<ToolCallRejectedData['by']> {
  if (outcome.decision !== 'aborted') return stopBy();
  const [event] = await journal.get([outcome.resolvedSeq]);
  const reason = event?.type === 'approval.resolved' ? Reflect.get(Object(event.data), 'abortReason') : undefined;
  return reason === 'paused' ? 'paused' : stopBy();
}

/**
 * 审批结果和停止信号一起等，信号先到交回 'stopped'。用户停止、暂停时审批已先被作废，结果先到，照旧按结果写；
 * 本机服务要停时审批原样留着，不再等；别的停止原因走到这里只是兜底，不让循环卡在等审批上。
*/
async function outcomeOrStop(outcome: Promise<ApprovalOutcome>, signal: AbortSignal): Promise<ApprovalOutcome | 'stopped'> {
  let onAbort = (): void => undefined;
  const stopped = new Promise<'stopped'>((resolve) => { onAbort = () => resolve('stopped'); });
  if (signal.aborted) onAbort();
  else signal.addEventListener('abort', onAbort, { once: true });
  try {
    return await Promise.race([outcome, stopped]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

export interface PipelineDeps {
  journal: Pick<Journal, 'append' | 'get'> & { blobs: BlobStore };
  policy: Pick<PolicyEngine, 'judge' | 'intercept'>;
  redactor: SecretRedactor;
  clock: Clock;
  /** 04 第 5.6 节沙箱外重跑时取新的 toolCallId。 */
  ids: IdGenerator;
  log: Logger;
  providerOf(tool: Tool): ToolOrigin | undefined;
  /** 写 tool.call_started 时的前提（04 第 5.3 节第 5 步）：给出的 reject 若是 stop、paused、takeover，按它写 by，别的算 stop。 */
  startGuard?: AppendOptions['guard'];
  onSettled?(call: SettledCall): void;
  graceMs?: number;
}


type Ok = Extract<Registered, { kind: 'ok' }>;
const BY_REASON = new Set(['stop', 'paused', 'takeover']);

export class RuntimeToolPipeline implements ToolCallPipeline {
  readonly #deps: PipelineDeps;

  constructor(deps: PipelineDeps) {
    this.#deps = deps;
  }

  async run(batch: { modelCallId: ModelCallId; calls: { toolCallId: ToolCallId; name: string; args: unknown }[] }, ctx: ToolCallBatchContext): Promise<ToolResultPart[][]> {
    const d = this.#deps;
    const scope = { agentId: ctx.agent.agentId, assignmentId: ctx.assignmentId, rootTaskId: ctx.rootTaskId, modelCallId: batch.modelCallId, workspace: ctx.workspace };
    const { drafts, items } = await registerBatch(batch.calls, ctx.tools, scope, this.#registerDeps());
    await d.journal.append(drafts);
    const ends: BackfillItem[] = [];
    let broken = false;
    /** 本机服务要停时放下了一个在等批准的：同一批后面的也不写，和被强杀时一样都留给恢复。 */
    let abandoned = false;
    for (const item of items) {
      const providerId = item.kind === 'ok' ? item.origin.providerId : undefined;
      const base = { toolCallId: item.call.toolCallId, tool: item.call.name, ...(providerId === undefined ? {} : { providerId }) };
      let end: CallEnd;
      if (item.kind === 'failed') end = { kind: 'failed', error: item.error };
      else if (abandoned) end = { kind: 'abandoned' };
      else if (broken) end = await this.#reject(scope, item.call.toolCallId, { by: 'skipped' });
      else end = await this.#runOne(item, ctx, scope);
      this.#settled(item, end);
      if (item.kind === 'ok' && end.sandboxDenied !== undefined && end.sandboxDenied.length > 0) {
        const retried = await this.#afterSandbox(item, end, end.sandboxDenied, ctx, scope);
        if (retried === 'abandoned') abandoned = true;
        else {
          end = retried.end;
          base.toolCallId = retried.toolCallId;
        }
      }
      if (end.kind === 'abandoned') abandoned = true;
      if (end.kind !== 'done' || !end.ok) broken = true;
      ends.push({ ...base, end });
    }
    return backfill(ends);
  }

  #registerDeps(): RegisterDeps {
    const d = this.#deps;
    return { redactor: d.redactor, blobs: d.journal.blobs, now: () => d.clock.now(), providerOf: (tool) => d.providerOf(tool) };
  }

  /**
 * 04 第 5.6 节：拦截记录交给 05；用户批准（或已有授权放行）后用同样的参数新开一个带 retryOf 的调用，照常走第 2 至 7 步。
 * 有几条拦截记录只交第一条（暂定：同一次运行越界几处，问一次就够）。重跑的那次不会再被沙箱拦，所以不再重跑。
 * 等批准时本机服务要停：不重跑、不再写，交回 abandoned（原调用的结束事件已经写了）。
*/
  async #afterSandbox(
    item: Ok, first: CallEnd, seqs: Seq[], ctx: ToolCallBatchContext, scope: CallScope & { workspace: string },
  ): Promise<{ end: CallEnd; toolCallId: ToolCallId } | 'abandoned'> {
    const d = this.#deps;
    const original = { end: first, toolCallId: item.call.toolCallId };
    const denial = (await d.journal.get(seqs)).find((e) => e.type === 'sandbox.denied');
    if (denial === undefined) return original;
    const data = denial.data as SandboxDeniedData;
    const reason = denialReason(data);
    const judgement = await d.policy.intercept({ kind: 'sandbox', seq: denial.seq, denial: data });
    const decision = judgement.verdict.decision;
    let refused: NotApproved | undefined = decision === 'allow' ? undefined : decision === 'handover' ? 'handover' : 'policy';
    if (decision === 'ask') {
      if (judgement.outcome === undefined) throw new Error(`拦截要问，却没有审批结果可等（${item.call.toolCallId}）`);
      const answer = await outcomeOrStop(judgement.outcome, ctx.signal);
      if (answer === 'stopped') {
        if (serviceStopping(ctx.signal)) return 'abandoned';
        refused = 'voided';
      } else refused = answer.decision === 'approved' ? undefined : answer.decision === 'denied' ? 'denied' : 'voided';
    }
    if (refused !== undefined) return { ...original, end: { ...first, note: notApprovedNote(reason, refused) } };
    const retryId = d.ids.next('tcl');
    const { drafts, items } = await registerBatch([{ ...item.call, toolCallId: retryId, retryOf: item.call.toolCallId }], ctx.tools, scope, this.#registerDeps());
    await d.journal.append(drafts);
    const retry = items[0];
    if (retry === undefined) throw new Error(`重跑 ${retryId} 没有登记结果`);
    const end: CallEnd = retry.kind === 'ok' ? await this.#runOne(retry, ctx, scope) : { kind: 'failed', error: retry.error };
    this.#settled(retry, end);
    const { sandboxDenied: _ignored, ...rest } = end;
    return { end: { ...rest, note: retriedNote(reason) }, toolCallId: retryId };
  }

  #settled(item: Registered, end: CallEnd): void {
    const status = settledStatus(end);
    const ok = item.kind === 'ok' ? item : undefined;
    const text = end.kind === 'rejected' || end.kind === 'abandoned' || status === 'not_run'
      ? undefined : end.kind === 'failed' ? end.error.message : end.error?.message ?? resultText(end.content);
    this.#deps.onSettled?.({
      toolCallId: item.call.toolCallId, tool: item.call.name, argsHash: ok?.argsHash ?? '', status,
      ...(text === undefined ? {} : { resultText: text }),
      ...(ok?.tool.pollable === true ? { pollable: true } : {}),
      ...(end.kind === 'done' && end.yield !== undefined ? { yield: end.yield } : {}),
      ...(end.kind === 'failed' && end.outcome !== undefined ? { outcome: end.outcome } : {}),
      ...(end.kind === 'rejected' ? { by: end.by } : {}),
    });
  }

  async #reject(scope: CallScope, toolCallId: ToolCallId, data: Omit<ToolCallRejectedData, 'toolCallId'>, cause?: Seq, agentText?: string): Promise<CallEnd> {
    await this.#deps.journal.append([rejected(scope, { toolCallId, ...data }, cause)]);
    return { kind: 'rejected', by: data.by, ...(data.handover === undefined ? {} : { handover: data.handover }), ...(agentText === undefined ? {} : { agentText }) };
  }

  async #runOne(item: Ok, ctx: ToolCallBatchContext, scope: CallScope): Promise<CallEnd> {
    const d = this.#deps;
    const id = item.call.toolCallId;
    const stopBy = (): ToolCallRejectedData['by'] => {
      const reason = stopReasonOf(ctx.signal);
      return reason === 'urgent_instruction' ? 'stop' : reason;
    };
    if (ctx.signal.aborted) return this.#reject(scope, id, { by: stopBy() });
    // 第 2、3 步
    const judgement = await d.policy.judge({
      agentId: scope.agentId, rootTaskId: scope.rootTaskId, assignmentId: scope.assignmentId,
      subject: {
        kind: 'tool_call', toolCallId: id, tool: item.tool.name, providerTrust: item.origin.trust, baseCategory: item.tool.category, facts: item.facts, argsHash: item.argsHash,
        ...(item.call.retryOf === undefined ? {} : { retryOf: item.call.retryOf }),
        ...(item.declaredEffect === undefined ? {} : { declaredEffect: item.declaredEffect }),
      },
    });
    const verdict = judgement.verdict;
    const approvalId = judgement.approvalId ?? verdict.approvalId;
    const withApproval = approvalId === undefined ? {} : { approvalId };
    let cause = judgement.decidedSeq;
    if (verdict.decision === 'deny') return this.#reject(scope, id, { by: 'policy', ...withApproval }, cause, verdict.agentText);
    if (verdict.decision === 'ask' || verdict.decision === 'handover') {
      if (judgement.outcome === undefined) throw new Error(`判定是 ${verdict.decision}，却没有审批结果可等（${id}）`);
      const outcome = await outcomeOrStop(judgement.outcome, ctx.signal);
      if (outcome === 'stopped') return serviceStopping(ctx.signal) ? { kind: 'abandoned' } : this.#reject(scope, id, { by: stopBy(), ...withApproval }, cause);
      cause = outcome.resolvedSeq;
      if (verdict.decision === 'handover') {
        if (outcome.decision === 'aborted') return this.#reject(scope, id, { by: await rejectBy(d.journal, outcome, stopBy), ...withApproval }, cause);
        const handover = outcome.decision === 'done' ? 'user_done' : 'user_declined';
        return this.#reject(scope, id, { by: 'handover', handover, ...withApproval }, cause, outcome.agentText);
      }
      if (outcome.decision === 'denied') return this.#reject(scope, id, { by: 'user', ...withApproval }, cause, outcome.agentText);
      if (outcome.decision !== 'approved') return this.#reject(scope, id, { by: await rejectBy(d.journal, outcome, stopBy), ...withApproval }, cause);
    }
    // 第 4 步
    if (ctx.signal.aborted) return this.#reject(scope, id, { by: stopBy(), ...withApproval }, cause);
    const exec: Omit<ToolExecContext, 'signal'> = {
      agentId: scope.agentId, assignmentId: scope.assignmentId, toolCallId: id, rootTaskId: scope.rootTaskId, layers: ctx.layers,
      workspace: ctx.workspace, blobs: d.journal.blobs, emitOutput: () => undefined,
      ...(item.tool.category === 'collab' && ctx.collab !== undefined ? { collab: ctx.collab } : {}),
    };
    let leaseId: LeaseId | undefined;
    if (item.tool.needsComputer !== undefined) {
      const got = item.tool.acquireComputer === undefined
        ? { unavailable: '这个工具没有取电脑会话的办法' }
        : await item.tool.acquireComputer({ agentId: scope.agentId, rootTaskId: scope.rootTaskId, assignmentId: scope.assignmentId, toolCallId: id, signal: ctx.signal });
      if ('cancelled' in got) return this.#reject(scope, id, { by: stopBy(), ...withApproval }, cause);
      if ('unavailable' in got) {
        const error = { kind: 'computer_unavailable', message: got.unavailable };
        await d.journal.append([failed(scope, { toolCallId: id, error, started: false, ...withApproval })]);
        return { kind: 'failed', error };
      }
      Object.assign(exec, { computerSessionId: got.computerSessionId, epoch: got.epoch });
      leaseId = got.leaseId;
    }
    const sandbox = item.tool.boundary === undefined ? undefined : await item.tool.boundary({ ...exec, signal: ctx.signal });
    // 第 5 步
    try {
      await d.journal.append([started(scope, {
        toolCallId: id, summary: item.summary,
        ...(exec.computerSessionId === undefined ? {} : { computerSessionId: exec.computerSessionId }),
        ...(leaseId === undefined ? {} : { leaseId }), ...(sandbox === undefined ? {} : { sandbox }),
      }, cause)], d.startGuard === undefined ? {} : { guard: d.startGuard });
    } catch (error) {
      if (!(error instanceof Error) || error.name !== 'JournalAppendError' || Reflect.get(error, 'reason') !== 'guard') throw error;
      const by = BY_REASON.has(error.message) ? (error.message as ToolCallRejectedData['by']) : 'stop';
      return this.#reject(scope, id, { by, ...withApproval }, cause);
    }
    // 第 6、7 步
    const output = new OutputWriter(d, scope, id);
    const end = await executeTool(item.tool, item.args, { ...exec, emitOutput: (stream, text) => output.push(stream, text) }, ctx.signal, d.clock, d.graceMs ?? INTERRUPT_GRACE_MS);
    await output.close();
    return this.#finish(scope, id, end, withApproval);
  }

  async #finish(scope: CallScope, id: ToolCallId, end: ExecEnd, withApproval: { approvalId?: ApprovalId }): Promise<CallEnd> {
    const d = this.#deps;
    if (end.kind === 'interrupted') {
      await d.journal.append([failed(scope, {
        toolCallId: id, error: end.error, started: true, outcome: end.outcome, ...withApproval,
        ...(end.cause === undefined ? {} : { cause: end.cause }),
        ...(end.effects === undefined ? {} : { effects: end.effects }),
        ...(end.effectsComplete === undefined ? {} : { effectsComplete: end.effectsComplete }), ...reapedOf(end),
      })]);
      return { kind: 'failed', error: end.error, outcome: end.outcome, ...(end.cause === undefined ? {} : { cause: end.cause }) };
    }
    const o = end.outcome;
    if (o.error !== undefined) {
      const unknown = UNKNOWN_OUTCOME.get(o.error.kind);
      await d.journal.append([failed(scope, {
        toolCallId: id, error: o.error, started: true, ...withApproval, effects: o.effects ?? [], effectsComplete: o.effectsComplete, ...reapedOf(o),
        ...(unknown === undefined ? {} : { outcome: 'unknown' as const }),
      })]);
      if (unknown !== undefined) return { kind: 'failed', error: { kind: o.error.kind, message: unknown }, content: o.content, outcome: 'unknown', ...denied(o) };
      return { kind: 'failed', error: o.error, content: o.content, ...denied(o) };
    }
    const result = await d.journal.blobs.put(utf8Bytes(resultText(o.content)), 'text/plain; charset=utf-8');
    await d.journal.append([finished(scope, {
      toolCallId: id, ok: o.ok, result, effects: o.effects ?? [], effectsComplete: o.effectsComplete, durationMs: end.durationMs,
      ...(o.exitCode === undefined ? {} : { exitCode: o.exitCode }), ...(o.netHosts === undefined ? {} : { netHosts: o.netHosts }), ...reapedOf(o),
    })]);
    return { kind: 'done', ok: o.ok, content: o.content, ...(o.yield === undefined ? {} : { yield: o.yield }), ...denied(o) };
  }
}
