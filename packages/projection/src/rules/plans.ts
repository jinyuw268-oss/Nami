// Rule of extrapolation of the scheme (04b Section 3.1 diagram; shape by section 15 PlanState).
// latest.rationale Remove plan.proposed It's...rationale, plan.revised It's...reason, the type by event is TextField: The supervisor writes model text, and you change the normal string ()04b Section 2.1, 4.2)
// Preconditions for writing (in the case of 04b Section 3.1, 4.2) is also mentioned here: the base number of the amendment, the confirmation number is the latest; the event is not changed, and it is not reported wrong here.
// Completed only by the end of the mission or cancelled: error, stop while you're handling it, and the program can be revised and retried (same formula as section 6.3 "In the current mission" in 05).
import type { ActorRef, AgentId, EventEnvelope, PlanId, PlanItem, TaskId, TextField } from '@product/protocol';
import type { Projector } from '../projection.js';
import { track, type Tracked } from '../tracked.js';
import { asCore, patch, sortedValues } from './core.js';

export interface PlanRevision { revision: number; items: PlanItem[]; rationale?: TextField; by: ActorRef }
export type PlanStatus = 'awaiting_confirmation' | 'active' | 'discarded' | 'closed';

export interface PlanState {
  planId: PlanId; rootTaskId: TaskId; leadAgentId: AgentId;
  latest: Tracked<PlanRevision>;
  confirmedRevision: Tracked<number | null>;
  status: Tracked<PlanStatus>;
  /** Number of amendments that are directly effective by the supervisor after commencement of work: by Yes lead It's...plan.confirmed (04b Section 4.3.*/
  leadRevisions: number;
  /** itemId The mission that it created.*/
  taskOf: Record<string, TaskId>;
}

export type Plans = Record<string, PlanState>;
interface Before { tasks: Record<string, { root?: { leadAgentId: AgentId } }> }

const OPEN: ReadonlySet<PlanStatus> = new Set(['awaiting_confirmation', 'active']);

/** plan.confirmed This is a programme that is still open (to be confirmed or effective) and recognizes the latest revision... The mandate rules are based on the same premise.*/
export function confirmable(plan: PlanState | undefined, revision: number): plan is PlanState {
  return plan !== undefined && OPEN.has(plan.status.value) && plan.latest.value.revision === revision;
}

function applyEvent(plans: Plans, event: EventEnvelope, before: Before): Plans {
  const e = asCore(event);
  switch (e.type) {
    case 'plan.proposed': {
      const lead = before.tasks[e.data.rootTaskId]?.root?.leadAgentId;
      if (plans[e.data.planId] !== undefined || lead === undefined) return plans;
      return patch(plans, e.data.planId, {
        planId: e.data.planId, rootTaskId: e.data.rootTaskId, leadAgentId: lead,
        latest: track({ revision: e.data.revision, items: e.data.items, rationale: e.data.rationale, by: e.actor }, e),
        confirmedRevision: track<number | null>(null, e),
        status: track<PlanStatus>('awaiting_confirmation', e),
        leadRevisions: 0, taskOf: {},
      });
    }
    case 'plan.revised': {
      const plan = plans[e.data.planId];
      if (plan === undefined || !OPEN.has(plan.status.value) || plan.latest.value.revision !== e.data.base) return plans;
      const reason = e.data.reason === undefined ? {} : { rationale: e.data.reason };
      return patch(plans, plan.planId, { ...plan, latest: track({ revision: e.data.revision, items: e.data.items, ...reason, by: e.actor }, e) });
    }
    case 'plan.confirmed': {
      const plan = plans[e.data.planId];
      if (!confirmable(plan, e.data.revision)) return plans;
      return patch(plans, plan.planId, {
        ...plan,
        confirmedRevision: plan.confirmedRevision.value === e.data.revision ? plan.confirmedRevision : track<number | null>(e.data.revision, e),
        status: plan.status.value === 'active' ? plan.status : track<PlanStatus>('active', e),
        leadRevisions: plan.leadRevisions + (e.data.by === 'lead' ? 1 : 0),
      });
    }
    case 'plan.discarded': {
      const plan = plans[e.data.planId];
      if (plan?.status.value !== 'awaiting_confirmation') return plans;
      return patch(plans, plan.planId, { ...plan, status: track<PlanStatus>('discarded', e) });
    }
    case 'task.created': {
      if (e.data.parentId === null) return plans;
      const plan = plans[e.data.planId];
      if (plan === undefined || plan.taskOf[e.data.planItemId] === e.data.taskId) return plans;
      return patch(plans, plan.planId, { ...plan, taskOf: { ...plan.taskOf, [e.data.planItemId]: e.data.taskId } });
    }
    case 'task.completed':
    case 'task.cancelled': {
      let next = plans;
      for (const plan of sortedValues(plans)) {
        if (plan.rootTaskId !== e.data.taskId || plan.status.value !== 'active') continue;
        next = patch(next, plan.planId, { ...plan, status: track<PlanStatus>('closed', e) });
      }
      return next;
    }
    default: return plans;
  }
}

export const plans: Projector<Plans, Before> = { name: 'plans', version: 1, initial: () => ({}), apply: applyEvent };
