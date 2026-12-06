// Eight-step tool lines (04 Section 5.3): Registration of the award of approval of resources and start of execution of completion of completion of filling back. Same batch of execution sequences one after another (Section 3.3),
// Any rejected or failed, and the rest of it.tool.call_rejected (by: skipped... there is no deadline for approval, Agent Always holding the table.
// And when you're approved, check the stop sign: no longer wait for the service, this one and the rest of the same, leave the approval as it is, and the next start will be filled with restoration of the flash shot 01 Section 9.1 (same killed).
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
 * A message to be sent to circulation when it is called to finish: a spin test (04 Section 4.7) and yield (Section 3.5) Use...status, resultText It means the same thing.LoopCall:
 * resultText It's the full text of the result before the cropping. The failure is the wrong message.outcome Only when interrupted or thrown after start (same)tool.call_failed.outcome),
 * by Only when rejected without implementation (same)tool.call_rejected.by); cycling these two newspapers StopOutcome I'm gonna drop this service without writing it.
 * Yes.not_run Neither of them.not_started.
*/
export interface SettledCall {
  toolCallId: ToolCallId; tool: string; argsHash: string; status: LoopCall['status'];
  resultText?: string; pollable?: boolean; yield?: ToolOutcome['yield'];
  outcome?: 'not_done' | 'partial' | 'unknown'; by?: ToolCallRejectedData['by'];
}

const denied = (o: ToolOutcome): { sandboxDenied?: Seq[] } => (o.sandboxDenied === undefined || o.sandboxDenied.length === 0 ? {} : { sandboxDenied: o.sandboxDenied });

/** 04 Section 5.7: reaped The #0 is #0, leftovers It's empty.*/
const reapedOf = (o: ReapedLeftovers): ReapedLeftovers => ({
  ...(o.reaped === undefined || o.reaped === 0 ? {} : { reaped: o.reaped }),
  ...(o.leftovers === undefined || o.leftovers.length === 0 ? {} : { leftovers: o.leftovers }),
});

const NOT_RUN_CAUSES: ReadonlySet<string> = new Set(['stop', 'takeover', 'urgent_instruction']);

/**
 * The error in the tool report is not unknown, and the first line of the model (04 Section 5.5.5.7): the packaging process is lost after the command has been lifted and may have been run
 * (06 Section 4.5 5 Steps)tool.call_failed Add outcome: 'unknown'I'm gonna change the script.
*/
const UNKNOWN_OUTCOME: ReadonlyMap<string, string> = new Map<ExecToolErrorCode, string>([['sandbox_wrapper_lost', '命令可能已经运行，结果未知']]);

function settledStatus(end: CallEnd): LoopCall['status'] {
  if (end.kind === 'abandoned') return 'not_run';
  if (end.kind === 'rejected') return end.by === 'policy' || end.by === 'user' ? 'rejected' : 'not_run';
  if (end.kind === 'failed') return end.cause !== undefined && NOT_RUN_CAUSES.has(end.cause) ? 'not_run' : 'failed';
  return end.ok ? 'ok' : 'failed';
}

/**
 * Suspend the approval before the cycle stops between two steps (in the case of the case of the United States of America)04b The end of the period is not yet in place, but the end of the period is now in effect.
 * stopReasonOf It's gonna be a default.stop;in the record abortReason Yes.paused, the call that didn't start is written by it by.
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
 * The approval results and the stop signal wait. The signal is returned. 'stopped'... users stop and approval is cancelled when suspended, with the result being first arrived and the result written as usual;
 * The service is to be stopped and approved as it is, and no longer wait; the other reason for stopping is to go down here and keep the loop card from waiting for approval.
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
  /** 04 During rerun of Sandbox 5.6 toolCallId. */
  ids: IdGenerator;
  log: Logger;
  providerOf(tool: Tool): ToolOrigin | undefined;
  /** Write tool.call_started Time scenario (04 Section 5.3 5 moves): given reject If it is, stop, paused, takeover- Put it down.by I'll take care of it.stop. */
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
    /** One of the services was to be stopped while awaiting approval: the same ones were not written, as they were when they were killed.*/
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
 * Section 5.6: Interception records handed over to 05; user approval (or release authorized) with a new belt with the same parameters retryOf Call, take steps 2 to 7.
 * There are a few intercepts that only turn to the first one (tentative: several times across the border at the same time, one question only). The rerun is not stopped by sandboxes, so no rerun.
 * When the approval is granted, the service will stop: no rerun, no writing, return abandoned The original call's closed.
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
    // Step 2, 3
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
    // Step 4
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
    // Step 5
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
    // Step 6, 7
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
