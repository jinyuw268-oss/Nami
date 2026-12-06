// Mandate for the programme website (Section 5.1): plan.confirmed Then we'll write the website in the program.
// grant.created (kind: site, scope: task♪ TO THE WHOLE GROUP, origin: plan, cause Point this confirmation.
// Hosts already given in the same task are not rewrited; invalid skipping (when a scheme is proposed)validateSites I should have stopped it.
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

/** Subscriptions plan.confirmed; authorises to enter a line line and to press back and leave the mission unbroken.*/
export function watchPlanSites(core: Core): void {
  core.watchers.push((event: EventEnvelope) => {
    if (!isPlanConfirmed(event)) return;
    // Different: confirmation that the extrapolation of the event is set and authorization to enter the line line; failure to do so may be due to the fact that the same article was written elsewhere first
    void core.serial(() => writePlanSites(core, event)).catch((error: unknown) => {
      if (!isGuardRejection(error)) throw error;
    });
  });
}
