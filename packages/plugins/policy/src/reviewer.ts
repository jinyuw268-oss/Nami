// 模型代审（05 第 11 节、8.3）：可审的请求先交代审，60 秒内的批准或拒绝像你的回答一样生效；超时、出错按不执行；
// 同一根任务连续被拦 3 次、累计 20 次时这一次改为交回你。代审只拿系统事实（10 SR-65）。审的过程中你先回答的，代审的结论不再写。
import type { ActionCategory, ApprovalId, ApprovalRequest, ApprovalResolvedData, PolicyDecision, RuleCode } from '@product/protocol';
import { draft, SYSTEM, type Core } from './core.js';
import { blockEscalates, type ApprovalState } from './state.js';

export const REVIEW_MS = 60_000;
const NOT_REVIEWABLE: ReadonlySet<ActionCategory> = new Set(['self_permission', 'secrets', 'system_config', 'desktop_app', 'mcp_connect', 'payment']);

/** 能交代审吗：只审 action、sandbox_denied，类别不在不可审的几类里，且你开了代审、位置有担任者。 */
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
      // 预期失败：代审出的任何错都按不执行（05 第 11 节）；是我们中止的就不算
      (error: unknown) => stop.signal.aborted && error === stop.signal.reason ? { kind: 'cancelled' } : { kind: 'failed', why: 'error' },
    ),
    clock.sleep(REVIEW_MS, stop.signal).then(
      () => ({ kind: 'failed', why: 'timeout' }),
      // 预期失败：你先回答或代审先有结论时中止了这次等待；别的错照抛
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
