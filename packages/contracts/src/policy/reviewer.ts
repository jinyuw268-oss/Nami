// Extension point "Model Review" (05 § 11, reserved). Only first edition testkit- Yes.FakeReviewer.
import type { ActionCategory, ApprovalRequest, PolicyDecision, RuleCode } from '@product/protocol';

export interface Reviewer {
  readonly id: string;
  /** Only system facts (10)SR-65); recent: Same Agent Recent 20 decisions do not contain any modeled text.*/
  review(req: { request: Omit<ApprovalRequest, 'reason' | 'external'>;
                recent: { category: ActionCategory; rule: RuleCode; decision: PolicyDecision }[] },
         signal: AbortSignal): Promise<{ decision: 'approve' | 'deny' | 'escalate'; rationale: string }>;
}
