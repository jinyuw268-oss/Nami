// Engine of Approval and Permission (05 Section 4.1, 8, 9, 12): Decision writing policy.decided, to be asked in the same order approval.requested Back to the answer.outcome.
// There is no time limit for approval: only if you answer or disable, the engine does not have any time.
import type {
  AgentId, ApprovalRequest, EventDraft, GrantMatcher, Layer, PermissionCeiling, PlanId, Seq, SiteRule, TaskId, ToolCallId,
} from '@product/protocol';
import type {
  DispatchSignals, ExecBoundary, Interception, Judgement, PolicyAdmin, PolicyEngine, PolicyInput, PolicyVerdict,
} from '@product/contracts';
import { Core, draft, SYSTEM, type PolicyDeps, type ToolCallInput } from './core.js';
import { watchBudget } from './budget.js';
import { watchCeiling } from './ceiling-watch.js';
import { PolicyError } from './errors.js';
import { watchTaskGrants } from './grants-expiry.js';
import { watchPlanSites } from './plan-sites.js';
import { watchH1 } from './h1.js';
import { boundary, ceilingForLayers, clippedFields, oncePaths, validateSites } from './pure/ceiling.js';
import { denyReadEntryOf } from './pure/classify/call.js';
import { RULES_VERSION } from './pure/data.js';
import { actionSummary, consequenceFor, groupKey, verifiedFacts } from './pure/request.js';
import { decide, decideSite, effectiveMode, type SiteQuery } from './pure/decide.js';
import { createAdmin, createQueue, type Queue } from './queue.js';
import { review, reviewable } from './reviewer.js';
import type { ApprovalState } from './state.js';

const STAGE = { tool_call: 'pre', dispatch: 'dispatch', interception: 'interception', mcp_connect: 'pre' } as const;

function kindOf(input: PolicyInput, verdict: PolicyVerdict): ApprovalRequest['kind'] {
  if (verdict.decision === 'handover') return 'handover';
  if (input.subject.kind === 'interception' && input.subject.record.kind === 'sandbox') return 'sandbox_denied';
  return input.subject.kind === 'tool_call' && input.subject.facts.permission !== undefined ? 'permission' : 'action';
}

function subjectOf(input: PolicyInput): ApprovalRequest['subject'] {
  const { subject } = input;
  switch (subject.kind) {
    case 'tool_call': return { kind: 'tool_call', stage: 'pre' };
    case 'dispatch': return { kind: 'tool_call', stage: 'dispatch' };
    case 'interception': return { kind: 'interception', seq: subject.record.seq };
    case 'mcp_connect': return { kind: 'mcp_connect', serverId: subject.serverId, configHash: subject.configHash };
  }
}

function toolCallOf(input: PolicyInput): { toolCallId: ToolCallId; call: NonNullable<ApprovalRequest['call']> } | undefined {
  const { subject } = input;
  const assignment = input.assignmentId === undefined ? {} : { assignmentId: input.assignmentId };
  if (subject.kind === 'tool_call') return { toolCallId: subject.toolCallId, call: { tool: subject.tool, argsHash: subject.argsHash, ...assignment } };
  if (subject.kind === 'dispatch') return { toolCallId: subject.toolCallId, call: { tool: subject.call.tool, argsHash: subject.call.argsHash, ...assignment } };
  if (subject.kind !== 'interception' || subject.call === undefined) return undefined;
  const id = recordCall(subject.record);
  return id === undefined ? undefined : { toolCallId: id, call: { tool: subject.call.tool, argsHash: subject.call.argsHash, ...assignment } };
}

function recordCall(record: Interception): ToolCallId | undefined {
  switch (record.kind) {
    case 'sandbox': return record.denial.subject.kind === 'tool_call' || record.denial.subject.kind === 'fs_worker' ? record.denial.subject.toolCallId : undefined;
    case 'navigation': return record.block.toolCallId;
    case 'app': return record.blocked.toolCallId;
  }
}

/** Text of request (8.1).*/

/** Call the full web site in the parameters: Summaries of the website type "access to the full web site".*/
function urlsOf(input: PolicyInput): readonly string[] {
  const { subject } = input;
  const facts = subject.kind === 'tool_call' ? subject.facts : subject.kind === 'dispatch' ? subject.call.facts : undefined;
  return facts?.urls ?? [];
}

/** Address read on the pre-send page (button text does not count): The fact bar can be used to match "full address".*/
function observedUrls(input: PolicyInput): readonly string[] {
  const { subject } = input;
  if (subject.kind !== 'dispatch' || subject.signals.layer !== 'browser') return [];
  const { pageUrl, form } = subject.signals.page;
  return form?.action === undefined ? [pageUrl] : [pageUrl, form.action];
}

/** The name of the fact is a type (complete command, true path...), the value is verified only.*/
function requestFor(core: Core, input: PolicyInput, verdict: PolicyVerdict, ask: NonNullable<PolicyVerdict['ask']>): ApprovalRequest {
  const chosen = verdict.actions.find((a) => a.category === verdict.category) ?? verdict.actions[0];
  const target = chosen?.target ?? { kind: 'none' };
  const call = toolCallOf(input);
  const kind = kindOf(input, verdict);
  const denyRead = input.subject.kind === 'interception' ? denyReadEntryOf(input.subject.record) : undefined;
  return {
    approvalId: core.deps.ids.next('apr'), kind, agentId: input.agentId, rootTaskId: input.rootTaskId,
    ...(call === undefined ? {} : call),
    subject: subjectOf(input),
    action: {
      summary: actionSummary(chosen?.category ?? verdict.category, target, call?.call.tool, urlsOf(input)), category: verdict.category, target, items: verdict.actions,
      facts: verifiedFacts(verdict.actions, urlsOf(input), observedUrls(input), denyRead),
    },
    consequence: consequenceFor(kind, verdict.actions.map((a) => a.category), verdict.agentText),
    rule: verdict.rule, options: ask,
    route: reviewable(core, kind, verdict.actions.map((a) => a.category)) ? 'reviewer' : 'user', group: groupKey(input.rootTaskId, verdict.category, target),
  };
}

/** Internalize two additional features: to be pushed back from the record on startup and to be completed on restart (01 Section 9.1); plugin entry in start, recover- The middle.*/
export interface BuiltinPolicyEngine extends PolicyEngine<ApprovalState> {
  restore(): Promise<void>;
  recover(startedSeq?: Seq): EventDraft[];
}

class Engine implements BuiltinPolicyEngine {
  readonly #core: Core;
  readonly queue: Queue;
  readonly admin: PolicyAdmin;
  readonly #armH1: () => void;

  constructor(deps: PolicyDeps) {
    this.#core = new Core(deps);
    watchBudget(this.#core);
    watchTaskGrants(this.#core);
    watchPlanSites(this.#core);
    watchCeiling(this.#core);
    this.#armH1 = watchH1(this.#core).arm;
    this.queue = createQueue(this.#core);
    this.admin = createAdmin(this.#core);
  }

  judge(input: PolicyInput): Promise<Judgement> {
    const core = this.#core;
    return core.serial(async () => {
      const verdict = decide(input, core.view({ agentId: input.agentId, rootTaskId: input.rootTaskId }));
      const scope = { agentId: input.agentId, rootTaskId: input.rootTaskId, ...(input.assignmentId === undefined ? {} : { assignmentId: input.assignmentId }) };
      const call = toolCallOf(input);
      const request = verdict.ask === undefined ? undefined : requestFor(core, input, verdict, verdict.ask);
      const approvalId = request?.approvalId ?? verdict.approvalId;
      const decided = draft('policy.decided', {
        category: verdict.category, decision: verdict.decision, rule: verdict.rule, mode: verdict.mode,
        stage: STAGE[input.subject.kind], subject: input.subject.kind, actions: verdict.actions, globalMode: core.mode(), rulesVersion: RULES_VERSION,
        ...(call === undefined ? {} : { toolCallId: call.toolCallId }), ...(verdict.grantId === undefined ? {} : { grantId: verdict.grantId }),
        ...(approvalId === undefined ? {} : { approvalId }),
      }, { kind: 'system', module: 'policy' }, scope, call?.toolCallId ?? request?.approvalId);
      const drafts = request === undefined ? [decided] : [decided, draft('approval.requested', request, { kind: 'system', module: 'policy' }, scope, call?.toolCallId ?? request.approvalId)];
      if (input.subject.kind === 'tool_call') {
        core.calls.set(input.subject.toolCallId, { ...input, subject: input.subject });
        core.preActions.set(input.subject.toolCallId, verdict.actions);
      }
      if (request !== undefined && input.subject.kind === 'interception') core.holds.set(request.approvalId, holdOf(input.subject.record));
      const outcome = request === undefined ? undefined : core.wait(request.approvalId);
      const recent = core.recent.get(input.agentId) ?? [];
      core.remember(input.agentId, { category: verdict.category, rule: verdict.rule, decision: verdict.decision });
      const [written] = await core.append(drafts);
      if (verdict.decision === 'allow' && verdict.approvalId !== undefined && call?.toolCallId !== undefined) core.noteOnceUsed(verdict.approvalId, call.toolCallId);
      const asked = request === undefined ? undefined : core.approval(request.approvalId);
      if (asked?.status.value === 'reviewing') {
        // The trial is running backstage for up to 60 seconds; conclusion approval.resolved Here.outcome When I can't write it in.outcome End with this.
        void review(core, asked, recent).catch((error: unknown) => { core.fail(asked.approvalId, error); });
      }
      return {
        verdict, decidedSeq: written?.seq ?? 0,
        ...(request === undefined ? {} : { approvalId: request.approvalId }), ...(outcome === undefined ? {} : { outcome }),
      };
    });
  }

  recheck(toolCallId: ToolCallId, signals: DispatchSignals): Promise<Judgement> {
    const pre = this.#core.calls.get(toolCallId);
    if (pre === undefined) return Promise.reject(new PolicyError('policy.unknown_call', `没有这次调用开始前的判定：${toolCallId}`));
    const { subject } = pre;
    const preActions = this.#core.preActions.get(toolCallId) ?? [];
    const declaredEffect = this.#core.world().toolCalls[toolCallId]?.declaredEffect;
    return this.judge({
      agentId: pre.agentId, rootTaskId: pre.rootTaskId, ...(pre.assignmentId === undefined ? {} : { assignmentId: pre.assignmentId }),
      subject: {
        kind: 'dispatch', toolCallId, signals, preActions,
        call: { tool: subject.tool, baseCategory: subject.baseCategory, facts: subject.facts, argsHash: subject.argsHash, ...(declaredEffect === undefined ? {} : { declaredEffect }) },
      },
    });
  }

  intercept(rec: Interception): Promise<Judgement> {
    const id = recordCall(rec);
    const pre = id === undefined ? undefined : this.#core.calls.get(id);
    if (pre === undefined) return Promise.reject(new PolicyError('policy.unknown_call', `拦截找不到所属的调用（根任务未知）：第 ${rec.seq} 条`));
    const { subject } = pre;
    return this.judge({
      agentId: pre.agentId, rootTaskId: pre.rootTaskId, ...(pre.assignmentId === undefined ? {} : { assignmentId: pre.assignmentId }),
      subject: { kind: 'interception', record: rec, call: { tool: subject.tool, facts: subject.facts, argsHash: subject.argsHash } },
    });
  }

  async restore(): Promise<void> {
    await this.#core.restore();
    // If you let go of the whole thing once you're restarted, H1 Open it. Press it.mode.since Fill in the remaining time (Section 2.5)
    this.#armH1();
  }

  /**
 * (b) The approval pending (including in the context of a trial) is not recorded as a rejection; Agent This is the next step that will be resubmitted.
 * I'm not giving it to you.startedSeq Never.cause by the core service.started Serial number(s) for the Plugin recover This way.
*/
  recover(startedSeq?: Seq): EventDraft[] {
    return this.queue.list().map((a) => ({
      ...draft('approval.resolved', { approvalId: a.approvalId, decision: 'aborted', by: 'service_restart', abortReason: 'service_restart' },
        SYSTEM, {}, a.request.toolCallId ?? a.approvalId),
      ...(startedSeq === undefined ? {} : { cause: startedSeq }),
    }));
  }

  decideSite(q: SiteQuery & { url?: string }) {
    return decideSite(q, this.#core.view({ agentId: q.agentId, rootTaskId: q.rootTaskId }));
  }

  boundaryFor(q: { agentId: AgentId; rootTaskId: TaskId; toolCallId?: ToolCallId }): ExecBoundary {
    const core = this.#core;
    const view = core.view(q);
    const mode = effectiveMode(view);
    const call = q.toolCallId === undefined ? undefined : core.calls.get(q.toolCallId);
    const file = isFileTool(call);
    const retryOf = call?.subject.retryOf;
    // The whole sandbox of the "only this time" command; the file tools remain enforce♪ More paths ♪onceWritable / onceReadable.
    const outside = !file && retryOf !== undefined && core.approvals().some((a) => a.request.kind === 'sandbox_denied' && a.request.toolCallId === retryOf && a.status.value === 'approved');
    const once = file && q.toolCallId !== undefined ? oncePaths(onceMatchers(core, q, retryOf)) : { writable: [], readable: [] };
    return boundary(mode, view.grants, q, outside, once);
  }

  ceilingFor(agentId: AgentId, rootTaskId?: TaskId): PermissionCeiling {
    return this.#core.ceilingFor(agentId, rootTaskId);
  }

  ceilingForNewAgent(leadAgentId: AgentId, rootTaskId: TaskId, layers: Layer[]): PermissionCeiling {
    return ceilingForLayers(this.#core.ceilingFor(leadAgentId, rootTaskId), layers);
  }

  previewPlan(planId: PlanId, revision: number): { sites: SiteRule[]; problems: string[]; clipped: { itemId: string; fields: (keyof PermissionCeiling)[] }[] } {
    const plan = this.#core.deps.plan?.(planId, revision) ?? { missing: 'plan' };
    if ('missing' in plan) throw new PolicyError('policy.unknown_call', `没有这个方案版本：${planId} 第 ${revision} 版`, { missing: plan.missing });
    const { rules, problems } = validateSites(plan.items.flatMap((i) => i.sites));
    const clipped = plan.items.flatMap((item) => {
      if (item.requested === undefined) return [];
      const fields = clippedFields(item.requested, this.ceilingForNewAgent(plan.leadAgentId, plan.rootTaskId, [...item.layers]));
      return fields.length === 0 ? [] : [{ itemId: item.itemId, fields }];
    });
    return { sites: rules, problems, clipped };
  }

  validateSites(entries: string[]): { rules: SiteRule[]; problems: string[] } {
    return validateSites(entries);
  }
}

const FILE_BASE: ReadonlySet<string> = new Set(['fs_read', 'fs_write', 'fs_delete']);

function isFileTool(call: ToolCallInput | undefined): boolean {
  if (call === undefined) return false;
  return call.subject.facts.program === undefined && FILE_BASE.has(call.subject.baseCategory);
}

/** This file tool calls "only this time": tied to it or to the original call it reruns, and not yet replaced by another call; the one that uses a wider "better" when it's ticked.*/
function onceMatchers(core: Core, q: { agentId: AgentId; rootTaskId: TaskId; toolCallId?: ToolCallId }, retryOf: ToolCallId | undefined): GrantMatcher[] {
  const out: GrantMatcher[] = [];
  for (const approval of core.approvals()) {
    if (approval.status.value !== 'approved' || approval.resolution?.scope !== 'once') continue;
    const request = approval.request;
    if (request.agentId !== undefined && request.agentId !== q.agentId) continue;
    if (request.rootTaskId !== undefined && request.rootTaskId !== q.rootTaskId) continue;
    if (request.toolCallId !== q.toolCallId && request.toolCallId !== retryOf) continue;
    const consumer = core.onceUsed.get(approval.approvalId);
    if (consumer !== undefined && consumer !== q.toolCallId) continue;
    if (consumer === undefined && approval.usedBy !== undefined) continue;
    const picked = approval.resolution?.answer?.kind === 'approve' ? approval.resolution.answer.objects : undefined;
    const chosen = picked !== undefined && picked.length > 0 ? picked : request.options.objects.map((object) => object.default);
    out.push(...chosen);
  }
  return out;
}

function holdOf(record: Interception): { denialId?: string; blockId?: string; computerSessionId?: string } {
  switch (record.kind) {
    case 'sandbox': return { denialId: record.denial.denialId };
    case 'navigation': return { blockId: record.block.blockId, computerSessionId: record.block.computerSessionId };
    case 'app': return {};
  }
}

export function createPolicyEngine(deps: PolicyDeps): BuiltinPolicyEngine {
  return new Engine(deps);
}
