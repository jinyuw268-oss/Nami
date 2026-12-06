// 方案的推算规则（04b 第 3.1 节的图；形状照第 15 节 PlanState）。
// latest.rationale 取 plan.proposed 的 rationale、plan.revised 的 reason，类型照事件是 TextField：主管写的是模型文字，你改的是普通字符串（04b 第 2.1、4.2 节）。
// 写入时的前提（04b 第 3.1、4.2 节）在这里同样当前提：修订的基础号、确认的修订号都要是最新的；对不上的事件不改状态，这里不替它报错。
// 已结束只看根任务完成或取消：出错、停下等你处理时方案还要能修订、重试（与 05 第 6.3 节“本次任务内”的失效同一种划法）。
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
  /** 开工后主管直接生效的修订次数：by 为 lead 的 plan.confirmed（04b 第 4.3 节）。 */
  leadRevisions: number;
  /** itemId → 由它产生的任务。 */
  taskOf: Record<string, TaskId>;
}

export type Plans = Record<string, PlanState>;
interface Before { tasks: Record<string, { root?: { leadAgentId: AgentId } }> }

const OPEN: ReadonlySet<PlanStatus> = new Set(['awaiting_confirmation', 'active']);

/** plan.confirmed 能落在这份方案上：方案还开着（待确认或生效），确认的是最新修订号。任务的规则用同一条前提。 */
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
