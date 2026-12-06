// Model albedo (05 § 11 8.3): a reviewable request is submitted to the trial and the approval or refusal is effective within 60 seconds as your answer; time outtime, error is not executed;
// The same mission was stopped three times in a row, and cumulatively, 20 times this time, and then you were returned.SR-65 You answered first during the trial, and the trial's conclusion is no longer written.
import type { ActionCategory, ApprovalId, ApprovalRequest, ApprovalResolvedData, PolicyDecision, RuleCode } from '@product/protocol';
import { draft, SYSTEM, type Core } from './core.js';
import { blockEscalates, type ApprovalState } from './state.js';

export const REVIEW_MS = 60_000;
const NOT_REVIEWABLE: ReadonlySet<ActionCategory> = new Set(['self_permission', 'secrets', 'system_config', 'desktop_app', 'mcp_connect', 'payment']);

/** Can we just go to trial?action, sandbox_denied The class is not in the untried categories, and you're in the acting position.*/
export function reviewable(core: Core, kind: ApprovalRequest['kind'], categories: readonly ActionCategory[]): boolean {
  if (core.deps.reviewer === undefined || !core.state.settings.reviewer.enabled) return false;
  return (kind === 'action' || kind === 'sandbox_denied') && !categories.some((c) => NOT_REVIEWABLE.has(c));
}

export interface RecentDecision { category: ActionCategory; rule: RuleCode; decision: PolicyDecision }

type Result = { kind: 'verdict'; decision: 'approve' | 'deny' | 'escalate'; rationale: string } | { kind: 'failed'; why: 'timeout' | 'error' } | { kind: 'cancelled' };

export async function review(core: Core, approval: ApprovalState, recent: readonly RecentDecision[]): Promise<void> {
  const { reviewer, clock } = core.deps;
  if (reviewer === undefined) return;
  const stop = new AbortController();
  core.reviews.set(approval.approvalId, stop);
  const { reason: _reason, external: _external, ...request } = approval.request;
  const result = await Promise.race<Result>([
    reviewer.review({ request, recent: [...recent] }, stop.signal).then(
      (v) => ({ kind: 'verdict', decision: v.decision, rationale: v.rationale }),
      // Expected failure: Any error in the prorogation is not executed (Section 05 11); we suspend it not count
      (error: unknown) => stop.signal.aborted && error === stop.signal.reason ? { kind: 'cancelled' } : { kind: 'failed', why: 'error' },
    ),
    clock.sleep(REVIEW_MS, stop.signal).then(
      () => ({ kind: 'failed', why: 'timeout' }),
      // Expected failure: you have to answer or stop this waiting when the substitute has reached a conclusion; other errors are made
      (error: unknown) => {
        if (stop.signal.aborted && error === stop.signal.reason) return { kind: 'cancelled' };
        throw error;
      },
    ),
  ]);
  stop.abort();
  core.reviews.delete(approval.approvalId);
  if (result.kind === 'cancelled') return;
  await core.serial(async () => {
    const now = core.approval(approval.approvalId);
    if (now?.status.value !== 'reviewing') return;
    await core.append([decided(core, now, result)]);
  });
}

function decided(core: Core, approval: ApprovalState, result: Exclude<Result, { kind: 'cancelled' }>): ReturnType<typeof draft> {
  const id = core.deps.reviewer?.id ?? '-';
  const { approvalId } = approval;
  const corr = approval.request.toolCallId ?? approvalId;
  const escalate = (reason: 'escalate' | 'repeated_blocks') => draft('approval.escalated', { approvalId, reason }, SYSTEM, {}, corr);
  if (result.kind === 'verdict' && result.decision === 'escalate') return escalate('escalate');
  if (result.kind === 'verdict' && result.decision === 'approve') {
    return resolved(approvalId, { decision: 'approved', scope: 'once', reviewer: { id, rationale: { modelText: result.rationale } } }, corr);
  }
  if (blockEscalates(core.state, approval.request.rootTaskId)) return escalate('repeated_blocks');
  const reviewer = result.kind === 'failed' ? { id, failed: result.why } : { id, rationale: { modelText: result.rationale } };
  return resolved(approvalId, { decision: 'denied', reviewer }, corr);
}

function resolved(approvalId: ApprovalId, data: Omit<ApprovalResolvedData, 'approvalId' | 'by'>, corr: string): ReturnType<typeof draft> {
  return draft('approval.resolved', { approvalId, by: 'reviewer', ...data }, SYSTEM, {}, corr);
}
