// 扩展点“模型代审”（05 第 11 节，预留）。首版只有 testkit 里的 FakeReviewer。
import type { ActionCategory, ApprovalRequest, PolicyDecision, RuleCode } from '@product/protocol';

export interface Reviewer {
  readonly id: string;
  /** 只给系统事实（10 SR-65）；recent：同一 Agent 最近 20 条判定，不含任何模型写的文字。 */
  review(req: { request: Omit<ApprovalRequest, 'reason' | 'external'>;
                recent: { category: ActionCategory; rule: RuleCode; decision: PolicyDecision }[] },
         signal: AbortSignal): Promise<{ decision: 'approve' | 'deny' | 'escalate'; rationale: string }>;
}
