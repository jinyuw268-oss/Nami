// 回答的校验与它带来的授权（05 第 6.1、6.3、8.2、12.2 节）。纯函数，队列先调这里再写事件。
// 手机（发起者带 deviceId）与电脑相同，只有预算“不设上限”不行；H2 开着时高风险的几类手机上不能批（2.5）。
import type {
  ActionCategory, ActorRef, ApprovalAnswer, ApprovalRequest, Grant, GrantMatcher, GrantScope, PolicySettings, TaskId,
} from '@product/protocol';

export type AnswerProblem =
  | { readonly code: 'invalid_answer'; readonly why: string }
  | { readonly code: 'answer_not_allowed_for_device'; readonly reason: 'answer_kind' | 'hardening' };

/** H2 只许在电脑上批的类别（2.5）。 */
export const PHONE_HIGH_RISK: ReadonlySet<ActionCategory> = new Set([
  'send', 'publish', 'submit', 'fs_outside', 'program_install', 'download_program', 'net_direct', 'secrets', 'system_config', 'self_permission', 'sandbox_escape',
]);

const ANSWER_OPTION = {
  approve: 'approve', deny: 'deny', handover_done: 'handover_done', handover_declined: 'handover_declined', keep_paused: 'keep_paused',
} as const;

const same = (a: GrantMatcher, b: GrantMatcher): boolean => JSON.stringify(a) === JSON.stringify(b);

function optionOf(answer: ApprovalAnswer): ApprovalRequest['options']['answers'][number] {
  if (answer.kind === 'budget') return answer.unlimited === true ? 'unlimited_budget' : 'raise_budget';
  return ANSWER_OPTION[answer.kind];
}

export function checkAnswer(request: ApprovalRequest, answer: ApprovalAnswer, actor: ActorRef, settings: PolicySettings, selfAppIds: readonly string[]): AnswerProblem | undefined {
  if (actor.kind !== 'user') return { code: 'invalid_answer', why: '只有你本人能回答审批' };
  const phone = actor.deviceId !== undefined;
  if (phone && answer.kind === 'budget' && answer.unlimited === true) return { code: 'answer_not_allowed_for_device', reason: 'answer_kind' };
  if (!request.options.answers.includes(optionOf(answer))) return { code: 'invalid_answer', why: `这条请求不能这样回答：${answer.kind}` };
  if (answer.kind !== 'approve') return undefined;
  const risky = [request.action.category, ...request.action.items.map((i) => i.category)].some((c) => PHONE_HIGH_RISK.has(c));
  if (phone && settings.hardening.phoneLowRiskOnly && request.kind !== 'handover' && request.kind !== 'budget' && risky) {
    return { code: 'answer_not_allowed_for_device', reason: 'hardening' };
  }
  if (!request.options.scopes.includes(answer.scope)) return { code: 'invalid_answer', why: `范围 ${answer.scope} 不在可选范围里` };
  for (const object of answer.objects ?? []) {
    if (!request.options.objects.some((o) => same(o.default, object) || (o.wider !== undefined && same(o.wider, object)))) {
      return { code: 'invalid_answer', why: '选的对象比请求给的宽' };
    }
    if (object.kind === 'app' && selfAppIds.includes(object.app.id)) return { code: 'invalid_answer', why: '本产品自己不能授权' };
  }
  if (answer.anySite === true && (answer.scope !== 'task' || request.action.category !== 'site')) return { code: 'invalid_answer', why: '“允许浏览任何网站”只在网站请求上、只有本次任务内' };
  return undefined;
}

/** 批准后要建的授权（6.1、6.3）：本次任务内、以后都才建；“只这一次”不建（桌面软件的租约授权等 06 的租约事件）。 */
export function grantsFor(
  request: ApprovalRequest, answer: Extract<ApprovalAnswer, { kind: 'approve' }>, rootTaskId: TaskId | undefined, nextId: () => Grant['grantId'],
): Grant[] {
  if (answer.scope === 'once') return [];
  const scope: Exclude<GrantScope, 'once'> = answer.scope;
  const objects = answer.objects ?? request.options.objects.map((o) => o.default);
  const matchers: GrantMatcher[] = answer.anySite === true ? [...objects, { kind: 'any_site', channel: 'browser' }] : objects;
  return matchers.map((matcher) => ({
    grantId: nextId(),
    kind: matcher.kind === 'site' || matcher.kind === 'any_site' ? 'site' : matcher.kind === 'app' ? 'desktop_app' : 'action',
    scope, ...(scope === 'task' && rootTaskId !== undefined ? { rootTaskId } : {}),
    matcher, appliesTo: 'team', origin: { kind: 'approval', approvalId: request.approvalId },
  }));
}
