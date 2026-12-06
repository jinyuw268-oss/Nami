// 05. Section 8.2, 12.2, 12.3. Answer by the sponsor to verify: deviceId It's a phone.
// "Waited" from approval.requested Time count (%1)ApprovalState.requestedAt I'll give it back to you without recalculating.
import type {
  AbortReason, ActorRef, ApprovalAnswer, ApprovalId, ApprovalMode, ApprovalResolvedData, EventDraft, Grant, GrantId, PolicySettings,
} from '@product/protocol';
import type { ApprovalQueue, PolicyAdmin } from '@product/contracts';
import { draft, isGuardRejection, SYSTEM, type Core } from './core.js';
import { PolicyError } from './errors.js';
import { checkAnswer, grantsFor } from './pure/answer.js';
import { applies, matches } from './pure/grants.js';
import { isWaiting, type ApprovalState } from './state.js';

export type Queue = ApprovalQueue<ApprovalState>;

function resolvedFor(approval: ApprovalState, answer: ApprovalAnswer, grantIds: GrantId[]): ApprovalResolvedData {
  const base = { approvalId: approval.approvalId, by: 'user' as const, answer };
  switch (answer.kind) {
    case 'approve': return { ...base, decision: 'approved', scope: answer.scope, ...(grantIds.length === 0 ? {} : { grantIds }) };
    case 'deny': return { ...base, decision: 'denied' };
    case 'handover_done': return { ...base, decision: 'done', handover: 'user_done' };
    case 'handover_declined': return { ...base, decision: 'denied', handover: 'user_declined' };
    case 'budget': return { ...base, decision: 'approved' };
    case 'keep_paused': return { ...base, decision: 'denied' };
  }
}

// The new mandate covers other pending requests: those are dealt with together with approval (8.2 and 8) and are not subject to approval.by=grant)
function covered(core: Core, grants: readonly Grant[], except: ApprovalId): ApprovalState[] {
  return core.approvals().filter((a) => {
    const { request } = a;
    if (a.approvalId === except || !isWaiting(a) || request.kind === 'handover' || request.kind === 'budget') return false;
    if (request.agentId === undefined || request.rootTaskId === undefined) return false;
    const who = { agentId: request.agentId, rootTaskId: request.rootTaskId };
    return request.action.items.every((item) => grants.some((g) => applies(g, who) && matches(g.matcher, { action: item })));
  });
}

function selfAppIds(core: Core, approval: ApprovalState): readonly string[] {
  const { agentId, rootTaskId } = approval.request;
  return agentId === undefined || rootTaskId === undefined ? [] : core.deps.base({ agentId, rootTaskId }).machine.selfAppIds;
}

/** Results in force (8.2): resolution Take the equipment and time, take it from the event that set it.*/
async function alreadyResolved(core: Core, approvalId: ApprovalId): Promise<PolicyError> {
  const r = core.approval(approvalId)?.resolution;
  if (r === undefined) return new PolicyError('approval.already_resolved', '这条审批已经处理过');
  const [event] = await core.deps.journal.get([r.seq]);
  const deviceId = event?.actor.kind === 'user' ? event.actor.deviceId : undefined;
  return new PolicyError('approval.already_resolved', '这条审批已经处理过', {
    resolution: {
      decision: r.decision, by: r.by, seq: r.seq, ...(r.scope === undefined ? {} : { scope: r.scope }),
      ...(deviceId === undefined ? {} : { deviceId }), ...(event === undefined ? {} : { at: event.ts }),
    },
  });
}

export function createQueue(core: Core): Queue {
  const abortWhere = (pick: (a: ApprovalState) => boolean, reason: AbortReason): Promise<ApprovalId[]> => core.serial(async () => {
    const hit = core.approvals().filter((a) => isWaiting(a) && pick(a));
    if (hit.length === 0) return [];
    await core.append(hit.map((a) => draft('approval.resolved', {
      approvalId: a.approvalId, decision: 'aborted', by: 'system', abortReason: reason,
    }, SYSTEM, {}, a.request.toolCallId ?? a.approvalId)));
    return hit.map((a) => a.approvalId);
  });

  return {
    list: () => core.approvals().filter(isWaiting).sort((a, b) => a.requestedSeq - b.requestedSeq),

    answer: (approvalId, answer, actor) => core.serial(async () => {
      const approval = core.approval(approvalId);
      if (approval === undefined) throw new PolicyError('approval.invalid_answer', `没有这条审批：${approvalId}`);
      if (!isWaiting(approval)) throw await alreadyResolved(core, approvalId);
      const problem = checkAnswer(approval.request, answer, actor, core.state.settings, selfAppIds(core, approval));
      if (problem?.code === 'invalid_answer') throw new PolicyError('approval.invalid_answer', problem.why);
      if (problem !== undefined) throw new PolicyError(problem.code, '这个回答手机上不能做，请到电脑上处理', { reason: problem.reason });
      const grants = answer.kind === 'approve' ? grantsFor(approval.request, answer, approval.request.rootTaskId, () => core.deps.ids.next('grt')) : [];
      const corr = approval.request.toolCallId ?? approvalId;
      const drafts: EventDraft[] = grants.map((g) => draft('grant.created', g, actor, {}, corr));
      drafts.push(draft('approval.resolved', resolvedFor(approval, answer, grants.map((g) => g.grantId)), actor, {}, corr));
      for (const other of covered(core, grants, approvalId)) {
        drafts.push(draft('approval.resolved', {
          approvalId: other.approvalId, decision: 'approved', by: 'grant', grantIds: grants.map((g) => g.grantId),
          ...(answer.kind === 'approve' ? { scope: answer.scope } : {}),
        }, SYSTEM, {}, other.request.toolCallId ?? other.approvalId));
      }
      try {
        await core.append(drafts, { guard: (world) => world.approvals[approvalId] !== undefined && isWaiting(world.approvals[approvalId]) ? true : { reject: '这条审批已经处理过' } });
      } catch (error) {
        // Expected failure: another (other equipment, acting, invalid) was written in first, pre-screening the whole batch; the rest was miscalculated
        if (!isGuardRejection(error)) throw error;
        throw await alreadyResolved(core, approvalId);
      }
    }),

    abort: (sel, reason) => {
      const keys = Object.entries(sel).filter(([, v]) => v !== undefined);
      if (keys.length === 0) return Promise.resolve([]);
      return abortWhere((a) => {
        const { request } = a;
        const have: Readonly<Record<string, string | undefined>> = {
          toolCallId: request.toolCallId, assignmentId: request.call?.assignmentId, agentId: request.agentId, rootTaskId: request.rootTaskId,
          computerSessionId: core.holds.get(a.approvalId)?.computerSessionId,
        };
        return keys.every(([k, v]) => have[k] === v);
      }, reason);
    },

    abandon: async (ref) => {
      if (ref.denialId === undefined && ref.blockId === undefined) return;
      await abortWhere((a) => {
        const hold = core.holds.get(a.approvalId);
        return hold !== undefined && (ref.denialId === undefined || hold.denialId === ref.denialId) && (ref.blockId === undefined || hold.blockId === ref.blockId);
      }, 'abandoned');
    },
  };
}

const isPhone = (actor: ActorRef): boolean => actor.kind === 'user' && actor.deviceId !== undefined;

function onlyUser(actor: ActorRef, what: string): void {
  if (actor.kind !== 'user') throw new PolicyError('insufficient_scope', `${what}只有你本人能改`, { reason: 'actor' });
}

function desktopOnly(actor: ActorRef, what: string): void {
  onlyUser(actor, what);
  if (isPhone(actor)) throw new PolicyError('insufficient_scope', `${what}只能在电脑上改`, { reason: 'device' });
}

export function createAdmin(core: Core): PolicyAdmin {
  return {
    // Cell phones can be cut to the point of not moving, default; open a completely undisturbed direct refusal, without writing an event
    setMode: (to: ApprovalMode, actor) => core.serial(async () => {
      if (actor.kind !== 'system') onlyUser(actor, '档位');
      if (to === 'full_access' && isPhone(actor)) throw new PolicyError('insufficient_scope', '手机上不能打开完全放开', { reason: 'value', field: 'mode' });
      const from = core.mode();
      if (from === to) return;
      await core.append([draft('policy.mode_changed', { from, to }, actor, {})]);
    }),

    addGrant: (g, actor) => core.serial(async () => {
      desktopOnly(actor, '授权');
      const grant: Grant = { ...g, grantId: core.deps.ids.next('grt'), origin: { kind: 'settings' } };
      await core.append([draft('grant.created', grant, actor, {})]);
      return grant.grantId;
    }),

    revokeGrant: (grantId, actor) => core.serial(async () => {
      desktopOnly(actor, '授权');
      if (core.world().grants[grantId]?.status.value !== 'active') return;
      await core.append([draft('grant.revoked', { grantId, reason: 'user' }, actor, {})]);
    }),

    updateSettings: (changes: Partial<PolicySettings>, actor) => core.serial(async () => {
      desktopOnly(actor, '审批设置');
      await core.append([draft('policy.settings_changed', { changes }, actor, {})]);
    }),
  };
}
