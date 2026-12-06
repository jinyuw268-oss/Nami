// 审批与档位的命令（08 第 6.2 节表、05 第 8.2、12.3 节）：交给 policy 位置的担任者（builtin.policy），领域拒绝按 PolicyError 的码回。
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
/** 请求体是 Partial<PolicySettings>（08 第 6.4 节），与 policy.settings_changed.changes 同一份字段。 */
const policyUpdateParams = object({
  timeouts: optional(object({ reviewerMs: duration })),
  pauseOnUserInput: optional(boolean()),
  reviewer: optional(object({ enabled: boolean(), reviewerId: optional(nonEmpty) })),
  hardening: optional(object({ fullAccessExpiry: boolean(), phoneLowRiskOnly: boolean() })),
  readOnlyPluginTools: optional(array(object({ providerId: nonEmpty, tool: nonEmpty }))),
});
/** 服务端填 grantId 和 origin: settings（05 第 12.3 节 addGrant）。约束与 grant 事件相同（05 第 6.1、6.3 节）。 */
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
 * 两个 403（answer_not_allowed_for_device、insufficient_scope）gateway 按 08 第 6.5 节先拦了；H2 打开时 policy 自己判的 hardening 那一种
 * 宿主的返回值带不出 403，原样抛，gateway 回 500（待架构师定）。policy.unknown_call 对这几条命令不该出现，同样抛。
 */
function policyRejection(error: unknown): HostOutcome<CommandOutcome> {
  if (!isPolicyError(error)) throw error;
  if (error.code === 'approval.invalid_answer') return rejected(error.code, 'invalid', error.message, error.details);
  if (error.code === 'approval.already_resolved') {
    // 界面按 alreadyResolvedDetails 读（08 第 7.2 节）；policy 给的不合格是它的缺陷，照抛。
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

/** previewPlan 抛的 policy.unknown_call 不原样回：缺版本 409，没有方案 404（08 第 2.3、6.3 节）。别的照抛。 */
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
