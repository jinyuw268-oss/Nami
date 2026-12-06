// Scene 2-plan (12 Section 5.5 2-1, 2-2; 04b Section 4.2: adhoc Plan to modify user confirmation.
// 2-1: No child in pre-confirmation records Agent Work commenced on 2-2: delete one item, reassign one item, replace one model, confirm landing in line with the revised programme.
import type { AgentId, EventEnvelope, PlanId, TaskId } from '@product/protocol';
import { SeededIds } from '@product/testkit';
import { taskEnded } from './1-notes.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const PLAN_SCRIPT = '2-plan';
export const PLAN_REQUEST = '写一个小页面并加检查和说明';

export const WORKER: { providerId: 'scripted'; modelId: 'worker' } = { providerId: 'scripted', modelId: 'worker' };
export const ALT: { providerId: 'scripted'; modelId: 'alt' } = { providerId: 'scripted', modelId: 'alt' };

const ROLE = { title: '实现', duties: '写代码' } as const;

function defaultAgent(events: readonly EventEnvelope[]): AgentId | null {
  for (const e of events) {
    if (isEvent(e, 'agent.created') && e.data.origin === 'default') return e.data.agentId;
  }
  return null;
}

/** Temporary team root tasks (plan_first). */
export async function startAdhoc(s: Scenario, request: string): Promise<TaskId> {
  if (defaultAgent(await s.events()) === null) throw new Error('没有默认 Agent');
  const taskId = new SeededIds({ seed: s.script.ids.seed, clock: s.clock }).next('tsk');
  await s.orchestrator().createRootTask({ taskId, request, workspace: s.dirs.workspace, mode: { kind: 'adhoc' } }, USER);
  return taskId;
}

export async function waitProposed(s: Scenario): Promise<{ planId: PlanId; events: EventEnvelope[] }> {
  const events = await s.until((all) => all.some((e) => isEvent(e, 'plan.proposed')));
  const proposed = events.find((e) => isEvent(e, 'plan.proposed'));
  if (proposed === undefined || !isEvent(proposed, 'plan.proposed')) throw new Error('没有 plan.proposed');
  return { planId: proposed.data.planId, events };
}

function createdById(events: readonly EventEnvelope[]): Map<string, EventEnvelope<'assignment.created'>> {
  const map = new Map<string, EventEnvelope<'assignment.created'>>();
  for (const e of events) {
    if (isEvent(e, 'assignment.created')) map.set(e.data.assignmentId, e);
  }
  return map;
}

/** On the sub-mission.purpose=work It's...assignment.started (Used)assignment.created-Cast.*/
export function childWorkStarted(events: readonly EventEnvelope[], rootTaskId: TaskId): EventEnvelope<'assignment.started'>[] {
  const created = createdById(events);
  return events.filter((e): e is EventEnvelope<'assignment.started'> => {
    if (!isEvent(e, 'assignment.started')) return false;
    const asg = created.get(e.data.assignmentId);
    return asg !== undefined && asg.data.purpose === 'work' && asg.data.taskId !== rootTaskId;
  });
}

/** 2-1: No programme sub-missions prior to confirmation, adhoc Agent Or work on the submission.*/
export function childWorkBeforeConfirm(events: readonly EventEnvelope[], rootTaskId: TaskId): string[] {
  const problems: string[] = [];
  for (const e of events) {
    if (isEvent(e, 'agent.created') && e.data.origin === 'adhoc') {
      problems.push(`确认前出现 adhoc Agent ${e.data.agentId}`);
    }
    if (isEvent(e, 'task.created') && e.data.parentId === rootTaskId) {
      const item = 'planItemId' in e.data ? e.data.planItemId : '?';
      problems.push(`确认前出现子任务 ${e.data.taskId}（${item}）`);
    }
  }
  for (const e of childWorkStarted(events, rootTaskId)) {
    problems.push(`确认前子任务开工 ${e.data.assignmentId}`);
  }
  return problems;
}

export async function reviseForAcceptance(s: Scenario, planId: PlanId): Promise<number> {
  return s.orchestrator().revisePlan(planId, 1, [
    { op: 'remove', itemId: 'docs' },
    {
      op: 'update', itemId: 'check',
      set: {
        assignee: {
          kind: 'new', slotKey: 'slot-check-2', name: '检查员', role: { title: '检查', duties: '写检查' },
          modelRef: WORKER, layers: ['fs'],
        },
      },
    },
    {
      op: 'update', itemId: 'page',
      set: {
        assignee: {
          kind: 'new', slotKey: 'slot-page', name: '页面', role: ROLE,
          modelRef: ALT, layers: ['fs'],
        },
      },
    },
  ], USER);
}

/** 2-2 journal: Mandate after confirmation/Agent/Models are consistent with the revised programme.*/
export function matchAfterConfirm(events: readonly EventEnvelope[], rootTaskId: TaskId, planId: PlanId): string[] {
  const problems: string[] = [];
  const revised = [...events].reverse().find((e) => isEvent(e, 'plan.revised') && e.data.planId === planId);
  if (revised === undefined || !isEvent(revised, 'plan.revised')) return ['没有 plan.revised'];
  if (revised.data.revision !== 2) problems.push(`修订号应为 2，实际 ${revised.data.revision}`);
  const itemIds = new Set(revised.data.items.map((i) => i.itemId));
  if (itemIds.has('docs')) problems.push('修订后仍有 docs');
  if (!itemIds.has('page') || !itemIds.has('check')) problems.push(`修订后项不对：${[...itemIds].join(',')}`);

  const confirmed = events.find((e) => isEvent(e, 'plan.confirmed') && e.data.planId === planId && e.data.revision === 2);
  if (confirmed === undefined) problems.push('没有 revision=2 的 plan.confirmed');

  const children = events.filter((e): e is EventEnvelope<'task.created'> => (
    isEvent(e, 'task.created') && e.data.parentId === rootTaskId
  ));
  const childItems = children.map((e) => ('planItemId' in e.data ? e.data.planItemId : undefined));
  if (childItems.length !== 2 || !childItems.includes('page') || !childItems.includes('check')) {
    problems.push(`确认后子任务项应为 page/check，实际 ${childItems.join(',')}`);
  }
  if (childItems.includes('docs')) problems.push('确认后仍有 docs 子任务');

  const agents = events.filter((e) => isEvent(e, 'agent.created') && e.data.origin === 'adhoc' && e.data.fromPlan?.planId === planId);
  if (agents.length !== 2) problems.push(`确认后应建 2 个 adhoc Agent，实际 ${agents.length}`);
  const bySlot = new Map(agents.flatMap((e) => (isEvent(e, 'agent.created') && e.data.fromPlan ? [[e.data.fromPlan.slotKey, e] as const] : [])));
  const page = bySlot.get('slot-page');
  const check = bySlot.get('slot-check-2');
  if (page === undefined || !isEvent(page, 'agent.created')) problems.push('缺 slot-page Agent');
  else if (page.data.modelRef?.providerId !== ALT.providerId || page.data.modelRef.modelId !== ALT.modelId) {
    problems.push(`页面 Agent 模型应为 alt，实际 ${JSON.stringify(page.data.modelRef)}`);
  }
  if (check === undefined || !isEvent(check, 'agent.created')) problems.push('缺 slot-check-2 Agent（改派）');
  else if (check.data.name !== '检查员') problems.push(`改派后名字应为检查员，实际 ${String(check.data.name)}`);

  return problems;
}

export async function stopRoot(s: Scenario, rootTaskId: TaskId): Promise<void> {
  await s.orchestrator().stop({ kind: 'root', rootTaskId }, USER);
  await s.until(taskEnded(rootTaskId));
}
