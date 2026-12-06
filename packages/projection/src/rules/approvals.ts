// 审批、授权、档位的推算规则（05 第 13.1 节 ApprovalState、GrantState，WorldState.mode）。
// 请求：approval.requested 进 reviewing（交代审）或 pending；approval.escalated 从 reviewing 到 pending；approval.resolved 定下来，之后不再变。
// 请求里的 deadline 不读：没人回答就一直等，A6 随后从数据里删去。
import type {
  ActorRef, ApprovalMode, ApprovalRequest, ApprovalResolvedData, EpochMs, EventEnvelope, Grant, Seq,
} from '@product/protocol';
import type { Projector } from '../projection.js';
import { track, type Tracked } from '../tracked.js';
import { asCore, patch } from './core.js';

export type ApprovalStatus = 'reviewing' | 'pending' | 'approved' | 'denied' | 'done' | 'aborted';

export interface ApprovalState {
  approvalId: ApprovalRequest['approvalId']; request: ApprovalRequest; requestedSeq: Seq;
  /** approval.requested 的 ts：“已等”和审批引擎从这里算（05 第 13.1 节随后写进）。 */
  requestedAt: EpochMs;
  status: Tracked<ApprovalStatus>;
  resolution?: ApprovalResolvedData & { seq: Seq };
  usedBy?: Seq;
}

export interface GrantState extends Grant {
  createdSeq: Seq; createdBy: ActorRef; status: Tracked<'active' | 'revoked'>;
  uses: number; lastUsedSeq?: Seq;
}

export type Approvals = Record<string, ApprovalState>;
export type Grants = Record<string, GrantState>;

const OPEN: ReadonlySet<ApprovalStatus> = new Set(['reviewing', 'pending']);

function applyApproval(approvals: Approvals, event: EventEnvelope): Approvals {
  const e = asCore(event);
  switch (e.type) {
    case 'approval.requested': {
      const d = e.data;
      return patch(approvals, d.approvalId, {
        approvalId: d.approvalId, request: d, requestedSeq: e.seq, requestedAt: e.ts, status: track(d.route === 'reviewer' ? 'reviewing' : 'pending', e),
      });
    }
    case 'approval.escalated': {
      const approval = approvals[e.data.approvalId];
      if (approval?.status.value !== 'reviewing') return approvals;
      return patch(approvals, approval.approvalId, { ...approval, status: track('pending', e) });
    }
    case 'approval.resolved': {
      const approval = approvals[e.data.approvalId];
      if (approval === undefined || !OPEN.has(approval.status.value)) return approvals;
      return patch(approvals, approval.approvalId, { ...approval, status: track(e.data.decision, e), resolution: { ...e.data, seq: e.seq } });
    }
    case 'policy.decided': {
      const id = e.data.approvalId;
      const approval = id === undefined ? undefined : approvals[id];
      if (approval === undefined || approval.status.value !== 'approved' || approval.usedBy !== undefined) return approvals;
      return patch(approvals, approval.approvalId, { ...approval, usedBy: e.seq });
    }
    default: return approvals;
  }
}

function applyGrant(grants: Grants, event: EventEnvelope): Grants {
  const e = asCore(event);
  switch (e.type) {
    case 'grant.created':
      return patch(grants, e.data.grantId, { ...e.data, createdSeq: e.seq, createdBy: e.actor, status: track('active', e), uses: 0 });
    case 'grant.revoked': {
      const grant = grants[e.data.grantId];
      if (grant?.status.value !== 'active') return grants;
      return patch(grants, grant.grantId, { ...grant, status: track('revoked', e) });
    }
    case 'policy.decided': {
      const id = e.data.grantId;
      const grant = id === undefined ? undefined : grants[id];
      return grant === undefined ? grants : patch(grants, grant.grantId, { ...grant, uses: grant.uses + 1, lastUsedSeq: e.seq });
    }
    default: return grants;
  }
}

export const approvals: Projector<Approvals> = { name: 'approvals', version: 2, initial: () => ({}), apply: applyApproval };
export const grants: Projector<Grants> = { name: 'grants', version: 1, initial: () => ({}), apply: applyGrant };

/** 档位初始为 workspace_auto（05 第 13.1 节）：没有事件作依据，basis 为空。 */
export const mode: Projector<Tracked<ApprovalMode>> = {
  name: 'mode', version: 1,
  initial: () => ({ value: 'workspace_auto', since: 0, basis: [] }),
  apply(state, event) {
    const e = asCore(event);
    if (e.type !== 'policy.mode_changed' || e.data.to === state.value) return state;
    return track(e.data.to, e);
  },
};
