// Orders for approval and slotting (08 Table 6.2, 05 Section 8.2, 12.3): to be handed over policy Positioner (Performer)builtin.policy), the field refused to press PolicyError The code back.
import type { ApprovalQueue, PolicyAdmin, PolicyEngine, PolicyError } from '@product/contracts';
import {
  alreadyResolvedDetails, appStrictness, approvalMode, approvalResolveParams, array, boolean, grantMatcher, grantScope, id, integer, literal, object, oneOf, optional,
  QUERY_SHAPES, refine, string, union,
} from '@product/protocol';
import type { CommandOutcome, HostOutcome } from '@product/contracts';
import { asJson, done, ok, rejected, withParams, type CommandRoutes, type QueryRoutes } from './outcome.js';

export interface HostPolicy {
  readonly queue: Pick<ApprovalQueue, 'answer'>;
  readonly admin: Pick<PolicyAdmin, 'setMode' | 'addGrant' | 'revokeGrant' | 'updateSettings'>;
  readonly previewPlan: PolicyEngine['previewPlan'];
}

const setModeParams = object({ mode: approvalMode });
const nonEmpty = string({ minLength: 1 });
const duration = integer({ min: 0 });
/** Requesting body: Partial<PolicySettings> (Section 6.4 of 08), and policy.settings_changed.changes Same field.*/
const policyUpdateParams = object({
  timeouts: optional(object({ reviewerMs: duration })),
  pauseOnUserInput: optional(boolean()),
  reviewer: optional(object({ enabled: boolean(), reviewerId: optional(nonEmpty) })),
  hardening: optional(object({ fullAccessExpiry: boolean(), phoneLowRiskOnly: boolean() })),
  readOnlyPluginTools: optional(array(object({ providerId: nonEmpty, tool: nonEmpty }))),
});
/** Service-Purpose Filling grantId and origin: settings (05 Section 12.3 addGrant...and the restrictions and the grant The same event (Section 6.1, 6.3).*/
const grantCreateParams = refine(
  object({
    kind: oneOf(['action', 'site', 'desktop_app']), scope: grantScope, rootTaskId: optional(id('tsk')), matcher: grantMatcher,
    appliesTo: union(literal('team'), object({ agentId: id('agt') })), leaseId: optional(id('lse')), strictness: optional(appStrictness),
  }),
  'task、once 必填 rootTaskId；once 只用于桌面软件、绑定 leaseId、appliesTo 为那个 Agent；task、always 的 appliesTo 为 team（05 第 6.1、6.3 节）',
  (grant) => (grant.scope === 'always' || grant.rootTaskId !== undefined)
    && (grant.scope !== 'once' || (grant.kind === 'desktop_app' && grant.leaseId !== undefined))
    && ((grant.scope === 'once') === (grant.appliesTo !== 'team')),
);
const grantRevokeParams = object({ grantId: id('grt') });

function isPolicyError(error: unknown): error is PolicyError {
  return error instanceof Error && error.name === 'PolicyError' && typeof (error as { code?: unknown }).code === 'string';
}

/**
 * Two 403 answer_not_allowed_for_device, insufficient_scope)gateway Blocked first under section 6.5; H2 When Open policy I decided to do it myself.hardening Which one?
 * The host's return value is not enough to carry 403, as it is, gateway 500 to be determined by the architect.policy.unknown_call These orders should not have happened, just like they did.
 */
function policyRejection(error: unknown): HostOutcome<CommandOutcome> {
  if (!isPolicyError(error)) throw error;
  if (error.code === 'approval.invalid_answer') return rejected(error.code, 'invalid', error.message, error.details);
  if (error.code === 'approval.already_resolved') {
    // Interface Press alreadyResolvedDetails Read (08 Section 7.2); policy The failure is its fault.
    const checked = alreadyResolvedDetails.check(error.details);
    if (!checked.ok) throw error;
    return rejected(error.code, 'guard', error.message, { resolution: asJson(checked.value.resolution) });
  }
  throw error;
}

async function applying(run: () => Promise<void>): Promise<HostOutcome<CommandOutcome>> {
  try {
    await run();
  } catch (error) {
    return policyRejection(error);
  }
  return done('applied');
}

/** previewPlan Throw it.policy.unknown_call No: No version 409, no option 404 (08 Section 2.3, 6.3). Other.*/
function previewRejection(error: unknown): HostOutcome<never> | undefined {
  if (!isPolicyError(error) || error.code !== 'policy.unknown_call') return undefined;
  const missing = error.details?.missing;
  if (missing === 'revision') return rejected('plan.revision_mismatch', 'guard', error.message);
  if (missing === 'plan') return rejected('not_found', 'not_found', error.message);
  return undefined;
}

export function policyQueries(policy: () => HostPolicy): QueryRoutes {
  return {
    'plan.preview': (params) => withParams('plan', QUERY_SHAPES['plan.preview'].params, params, (input) => {
      try {
        return Promise.resolve(ok(asJson(policy().previewPlan(input.planId, input.revision))));
      } catch (error) {
        const mapped = previewRejection(error);
        if (mapped !== undefined) return Promise.resolve(mapped);
        throw error;
      }
    }),
  };
}

export function policyCommands(policy: () => HostPolicy): CommandRoutes {
  return {
    'approval.resolve': (params, actor) => withParams('approval', approvalResolveParams, params,
      (p) => applying(() => policy().queue.answer(p.approvalId, p.answer, actor))),
    'policy.setMode': (params, actor) => withParams('policy', setModeParams, params,
      (p) => applying(() => policy().admin.setMode(p.mode, actor))),
    'policy.updateSettings': (params, actor) => withParams('policy', policyUpdateParams, params,
      (p) => applying(() => policy().admin.updateSettings(p, actor))),
    'grant.create': (params, actor) => withParams('grant', grantCreateParams, params, async (p) => {
      try {
        return done('applied', { grantId: await policy().admin.addGrant(p, actor) });
      } catch (error) {
        return policyRejection(error);
      }
    }),
    'grant.revoke': (params, actor) => withParams('grant', grantRevokeParams, params,
      (p) => applying(() => policy().admin.revokeGrant(p.grantId, actor))),
  };
}
