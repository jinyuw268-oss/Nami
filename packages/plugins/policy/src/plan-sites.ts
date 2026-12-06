// 方案网站授权（05 第 5.1 节）：plan.confirmed 之后，把该版方案项里的网站写成
// grant.created（kind: site，scope: task，对整个团队，origin: plan，cause 指向这次确认）。
// 同一根任务里已经授过的主机不重写；写不合法的跳过（提出方案时 validateSites 本应拦住）。
import type { EventEnvelope, Grant, PlanConfirmedData, SiteRule } from '@product/protocol';
import { draft, isGuardRejection, SYSTEM, type Core } from './core.js';
import { validateSites } from './pure/ceiling.js';

function sameSite(rule: SiteRule, grant: Grant): boolean {
  return grant.matcher.kind === 'site'
    && grant.matcher.rule.host === rule.host
    && grant.matcher.rule.subdomains === rule.subdomains;
}

async function writePlanSites(core: Core, event: EventEnvelope<'plan.confirmed'>): Promise<void> {
  const data: PlanConfirmedData = event.data;
  const plan = core.deps.plan?.(data.planId, data.revision);
  if (plan === undefined || 'missing' in plan) return;
  const { rules } = validateSites(plan.items.flatMap((item) => item.sites));
  const active = core.grants().filter((grant) => grant.scope === 'task' && grant.rootTaskId === plan.rootTaskId);
  const fresh = rules.filter((rule) => !active.some((grant) => sameSite(rule, grant)));
  if (fresh.length === 0) return;
  await core.append(fresh.map((rule) => {
    const grant: Grant = {
      grantId: core.deps.ids.next('grt'),
      kind: 'site',
      scope: 'task',
      rootTaskId: plan.rootTaskId,
      matcher: { kind: 'site', rule },
      appliesTo: 'team',
      origin: { kind: 'plan', planId: data.planId, revision: data.revision },
    };
    const written = draft('grant.created', grant, SYSTEM, {}, data.planId);
    written.cause = event.seq;
    return written;
  }));
}

function isPlanConfirmed(event: EventEnvelope): event is EventEnvelope<'plan.confirmed'> {
  return event.type === 'plan.confirmed';
}

/** 订阅 plan.confirmed；授权写入进串行队列，和压回、任务结束撤权互不插队。 */
export function watchPlanSites(core: Core): void {
  core.watchers.push((event: EventEnvelope) => {
    if (!isPlanConfirmed(event)) return;
    // 不等：确认事件的推算已落定，授权写入进串行队列；写不进去只可能是别处先写了同一条
    void core.serial(() => writePlanSites(core, event)).catch((error: unknown) => {
      if (!isGuardRejection(error)) throw error;
    });
  });
}
