// After work.lead Revision and duration of the proposed programme host.revisePlan (04b Section 4.2,4.3; P2-03 Slice E).
import type { AssignmentJob, CollabResult, PlanChangeInput, StopReason } from '@product/contracts';
import type { PlanState, TaskState } from '@product/projection';
import type {
  AgentId, AssignmentId, EventDraft, Layer, PermissionCeiling, PlanChange, PlanItem, Seq, TaskId, TextField,
} from '@product/protocol';
import { expandAttachmentRefs } from './attachments.js';
import { type Ctx } from './core.js';
import { avatarFor, providerConfigs } from './default-agent.js';
import { cancellation, draft, scopeOf, SYSTEM } from './drafts.js';
import { OrchestratorFailure } from './errors.js';
import {
  applyChanges, asModelText, awaitingPlan, checkItems, DEFAULT_CEILING,
} from './plan.js';
import { assignmentsOf, isOpen, rootEnded, type Check, type World } from './world.js';

const ACTIVE_OK = '方案修订已生效';
const NOT_STARTED = new Set(['pending', 'ready']);
const IN_PROGRESS = new Set(['running', 'failed', 'stopped']);
const DONE = new Set(['completed', 'cancelled']);

function activePlanOf(world: World, rootTaskId: TaskId): PlanState | undefined {
  return Object.values(world.plans).find((p) => p?.rootTaskId === rootTaskId && p.status.value === 'active');
}

function phaseOf(task: TaskState | undefined): 'missing' | 'not_started' | 'in_progress' | 'done' {
  if (task === undefined) return 'missing';
  const status = task.status.value;
  if (NOT_STARTED.has(status)) return 'not_started';
  if (IN_PROGRESS.has(status)) return 'in_progress';
  if (DONE.has(status)) return 'done';
  return 'missing';
}

/** 04b Table 4.3: This slice supports new; delete unworked and ongoing; change title/description/output/head (not completed); change dependency/layer (only not started).*/
function activeChangeProblems(world: World, plan: PlanState, oldItems: readonly PlanItem[], changes: readonly PlanChange[]): string[] {
  const problems: string[] = [];
  for (const change of changes) {
    if (change.op === 'add') continue;
    const taskId = plan.taskOf[change.itemId];
    const phase = phaseOf(taskId === undefined ? undefined : world.tasks[taskId]);
    if (change.op === 'remove') {
      if (phase === 'done') problems.push(`项「${change.itemId}」已完成或已取消，不能删`);
      else if (phase === 'missing') problems.push(`项「${change.itemId}」没有对应任务`);
      continue;
    }
    if (phase === 'done') {
      problems.push(`项「${change.itemId}」已完成或已取消，不能改`);
      continue;
    }
    if (phase === 'missing') {
      problems.push(`项「${change.itemId}」没有对应任务`);
      continue;
    }
    if (phase === 'in_progress' && (change.set.dependsOn !== undefined || change.set.layers !== undefined)) {
      problems.push(`项「${change.itemId}」进行中不能改依赖或层`);
    }
    if (oldItems.every((i) => i.itemId !== change.itemId)) problems.push(`方案里没有项「${change.itemId}」`);
  }
  return problems;
}

async function revisePendingByLead(ctx: Ctx, job: AssignmentJob, changes: readonly PlanChangeInput[], reason: string): Promise<CollabResult> {
  const asg = ctx.need(job.assignmentId);
  if (asg.purpose !== 'plan' || asg.taskId !== asg.rootTaskId) {
    return { ok: false, text: '只有拟方案委派能在确认前改方案。' };
  }
  const plan = awaitingPlan(ctx.world(), asg.rootTaskId);
  if (plan === undefined) return { ok: false, text: '没有待确认的方案。' };
  const applied = applyChanges(plan.latest.value.items, changes);
  if (applied.problems.length > 0) return { ok: false, text: '方案修订没有通过：', problems: applied.problems };
  const problems = checkItems(ctx, applied.items, plan.leadAgentId, plan.rootTaskId);
  if (problems.length > 0) return { ok: false, text: '方案没有通过检查：', problems };
  const base = plan.latest.value.revision;
  const revision = base + 1;
  const actor = { kind: 'agent' as const, agentId: job.agent.agentId };
  const check: Check = (world) => {
    const now = world.plans[plan.planId];
    if (now === undefined) return new OrchestratorFailure('not_found', `没有方案 ${plan.planId}`);
    if (now.status.value !== 'awaiting_confirmation') {
      return new OrchestratorFailure('precondition_failed', '方案不在待确认', { domain: 'plan.not_pending', current: { status: now.status.value } });
    }
    if (now.latest.value.revision !== base) {
      return new OrchestratorFailure('precondition_failed', '方案刚被改过，请刷新', {
        domain: 'plan.revision_mismatch', current: { revision: now.latest.value.revision },
      });
    }
    return undefined;
  };
  try {
    await ctx.write([draft('plan.revised', {
      planId: plan.planId, revision, base, changes: [...changes], items: applied.items, reason: asModelText(reason),
    }, actor, scopeOf(asg), { corr: plan.planId })], check);
  } catch (error) {
    if (error instanceof OrchestratorFailure) return { ok: false, text: error.message };
    throw error;
  }
  return { ok: true, text: `已提交方案修订 ${revision}，等用户确认；在此之前按原方案继续`, yield: { on: { kind: 'plan_confirmation', planId: plan.planId } } };
}

/** After starting work, the supervisor revises (04b 4.3 /: Same amount plan.revised + plan.confirmed (by: lead+ Landing.*/
async function reviseActiveByLead(ctx: Ctx, job: AssignmentJob, changes: readonly PlanChangeInput[], reason: string): Promise<CollabResult> {
  if (job.purpose !== 'work' || job.role !== 'lead' || job.taskId !== job.rootTaskId) {
    return { ok: false, text: '只有统筹中的主管能在开工后改方案。' };
  }
  const root = ctx.world().tasks[job.rootTaskId];
  if (root?.root === undefined || rootEnded(root) || root.status.value !== 'running') {
    return { ok: false, text: '根任务不在进行中，不能改方案。' };
  }
  const plan = activePlanOf(ctx.world(), job.rootTaskId);
  if (plan === undefined) return { ok: false, text: '没有生效中的方案。' };
  if (plan.leadAgentId !== job.agent.agentId) return { ok: false, text: '只有本方案的主管能修订。' };

  const oldItems = plan.latest.value.items;
  const gate = activeChangeProblems(ctx.world(), plan, oldItems, changes);
  if (gate.length > 0) return { ok: false, text: '方案修订没有通过：', problems: gate };
  const applied = applyChanges(oldItems, changes);
  if (applied.problems.length > 0) return { ok: false, text: '方案修订没有通过：', problems: applied.problems };
  const problems = checkItems(ctx, applied.items, plan.leadAgentId, plan.rootTaskId);
  if (problems.length > 0) return { ok: false, text: '方案没有通过检查：', problems };

  const base = plan.latest.value.revision;
  const revision = base + 1;
  const actor = { kind: 'agent' as const, agentId: job.agent.agentId };
  const avatars = await providerConfigs(ctx);
  const defaultModel = ctx.world().defaultModel.value;
  if (defaultModel === null) return { ok: false, text: '还没有设默认模型。' };
  const ceiling = (layers: readonly Layer[]): PermissionCeiling => (
    ctx.deps.ceilingForNewAgent?.(plan.leadAgentId, plan.rootTaskId, [...layers]) ?? DEFAULT_CEILING(layers)
  );

  const added = changes.filter((c): c is Extract<PlanChange, { op: 'add' }> => c.op === 'add');
  const removed = changes.filter((c): c is Extract<PlanChange, { op: 'remove' }> => c.op === 'remove');
  const updated = changes.filter((c): c is Extract<PlanChange, { op: 'update' }> => c.op === 'update');

  const newSlotAgents = new Map<string, AgentId>();
  const rememberSlot = (slot: string): void => {
    if (newSlotAgents.has(slot)) return;
    const existingId = Object.values(ctx.world().agents).find((a) => (
      a !== undefined && !a.archived
      && a.spec.value.fromPlan?.planId === plan.planId
      && a.spec.value.fromPlan.slotKey === slot
    ))?.spec.value.agentId;
    newSlotAgents.set(slot, existingId ?? ctx.deps.ids.next('agt'));
  };
  for (const change of added) {
    if (change.item.assignee.kind === 'new') rememberSlot(change.item.assignee.slotKey);
  }
  for (const change of updated) {
    if (change.set.assignee?.kind === 'new') rememberSlot(change.set.assignee.slotKey);
  }

  const agentIdOf = (item: PlanItem): AgentId => {
    if (item.assignee.kind === 'existing') return item.assignee.agentId;
    const id = newSlotAgents.get(item.assignee.slotKey);
    if (id === undefined) throw new Error(`缺 slot ${item.assignee.slotKey}`);
    return id;
  };

  const newTaskIds = new Map<string, TaskId>();
  for (const change of added) newTaskIds.set(change.item.itemId, ctx.deps.ids.next('tsk'));

  type Reassign = {
    taskId: TaskId;
    fromAgentId: AgentId;
    toAgentId: AgentId;
    newAgent: boolean;
    viaReassign: boolean;
    open?: ReturnType<typeof assignmentsOf>[number];
  };
  const reassigns: Reassign[] = [];
  for (const change of updated) {
    if (change.set.assignee === undefined) continue;
    const taskId = plan.taskOf[change.itemId];
    const item = applied.items.find((i) => i.itemId === change.itemId);
    const task = taskId === undefined ? undefined : ctx.world().tasks[taskId];
    if (taskId === undefined || item === undefined || task === undefined) continue;
    const fromAgentId = task.assigneeAgentId.value;
    if (fromAgentId === null) continue;
    const toAgentId = agentIdOf(item);
    if (toAgentId === fromAgentId) continue;
    const open = assignmentsOf(ctx.world(), plan.rootTaskId)
      .find((a) => a.taskId === taskId && a.purpose === 'work' && isOpen(a));
    const newAgent = item.assignee.kind === 'new'
      && ctx.world().agents[toAgentId] === undefined;
    // 04b 4.3: Work not started and no change in assignment task.updated; reassignment on assignment in progress or already in progress (10.2).
    const viaReassign = open !== undefined || phaseOf(task) === 'in_progress';
    reassigns.push({
      taskId, fromAgentId, toAgentId, newAgent, viaReassign,
      ...(open === undefined ? {} : { open }),
    });
  }

  const removeTaskIds = removed.flatMap((c) => {
    const taskId = plan.taskOf[c.itemId];
    return taskId === undefined ? [] : [taskId];
  });
  const openOnRemove = removeTaskIds.flatMap((taskId) => (
    assignmentsOf(ctx.world(), plan.rootTaskId).filter((a) => a.taskId === taskId && a.purpose === 'work' && isOpen(a))
  ));
  const openOnReassign = reassigns.flatMap((r) => (r.open === undefined ? [] : [r.open]));
  const evidenceByAsg = new Map<AssignmentId, Awaited<ReturnType<Ctx['evidenceOf']>>['evidence']>();
  for (const asg of [...openOnRemove, ...openOnReassign]) {
    evidenceByAsg.set(asg.assignmentId, (await ctx.evidenceOf(asg)).evidence);
  }

  const check: Check = (world) => {
    const now = world.plans[plan.planId];
    if (now === undefined) return new OrchestratorFailure('not_found', `没有方案 ${plan.planId}`);
    if (now.status.value !== 'active' || now.latest.value.revision !== base) {
      return new OrchestratorFailure('precondition_failed', '方案刚被改过或已不生效', {
        domain: 'plan.revision_mismatch', current: { revision: now.latest.value.revision, status: now.status.value },
      });
    }
    const rootNow = world.tasks[job.rootTaskId];
    if (rootNow?.root === undefined || rootEnded(rootNow) || rootNow.status.value !== 'running') {
      return new OrchestratorFailure('precondition_failed', '根任务不在进行中', { domain: 'task.invalid_state' });
    }
    return undefined;
  };

  try {
    await ctx.write((first: Seq): EventDraft[] => {
      const confirmedAt = first + 1;
      const drafts: EventDraft[] = [
        draft('plan.revised', {
          planId: plan.planId, revision, base, changes: [...changes], items: applied.items, reason: asModelText(reason),
        }, actor, {}, { corr: plan.planId }),
        draft('plan.confirmed', { planId: plan.planId, revision, by: 'lead' }, actor, {}, { cause: first, corr: plan.planId }),
      ];
      const cause = confirmedAt;

      for (const change of added) {
        const item = applied.items.find((i) => i.itemId === change.item.itemId);
        if (item === undefined) continue;
        if (item.assignee.kind === 'new') {
          const agentId = agentIdOf(item);
          const already = ctx.world().agents[agentId];
          if (already === undefined) {
            const layers = item.assignee.layers;
            drafts.push(draft('agent.created', {
              agentId,
              name: item.assignee.name,
              role: item.assignee.role,
              modelRef: item.assignee.modelRef,
              avatarRef: avatarFor(item.assignee.modelRef, avatars),
              avatarPinned: false,
              origin: 'adhoc',
              fromPlan: { planId: plan.planId, slotKey: item.assignee.slotKey },
              layers,
              skills: 'all',
              mcpServers: [],
              providerId: item.provider,
              parentAgentId: plan.leadAgentId,
              permissionCeiling: ceiling(layers),
            }, actor, { agentId }, { cause, corr: plan.planId }));
          }
        }
        const taskId = newTaskIds.get(item.itemId);
        if (taskId === undefined) throw new Error(`缺任务号 ${item.itemId}`);
        const dependsOn: TaskId[] = [];
        for (const dep of item.dependsOn) {
          const depId = plan.taskOf[dep] ?? newTaskIds.get(dep);
          if (depId === undefined) throw new Error(`缺依赖任务号 ${dep}`);
          dependsOn.push(depId);
        }
        const userAttachments = expandAttachmentRefs(ctx.world().tasks[plan.rootTaskId]?.root?.userAttachments, item.userAttachments);
        drafts.push(draft('task.created', {
          taskId,
          parentId: plan.rootTaskId,
          title: item.title,
          brief: item.brief,
          planId: plan.planId,
          planItemId: item.itemId,
          revision,
          assigneeAgentId: agentIdOf(item),
          dependsOn,
          expectedOutputs: item.expectedOutputs,
          layers: item.layers,
          provider: item.provider,
          ...(userAttachments === undefined ? {} : { userAttachments }),
        }, actor, { rootTaskId: plan.rootTaskId, taskId }, {
          cause, corr: plan.planId, ...(userAttachments === undefined ? {} : { blobs: userAttachments.map((att) => att.blob) }),
        }));
        if (item.dependsOn.length === 0) {
          drafts.push(draft('task.ready', { taskId }, SYSTEM, { rootTaskId: plan.rootTaskId, taskId }, { cause, corr: plan.planId }));
          const assignmentId = ctx.deps.ids.next('asg');
          const memberModel = item.assignee.kind === 'new'
            ? item.assignee.modelRef
            : item.assignee.modelRef ?? ctx.world().agents[item.assignee.agentId]?.spec.value.modelRef ?? defaultModel;
          drafts.push(draft('assignment.created', {
            assignmentId,
            taskId,
            assigneeAgentId: agentIdOf(item),
            requester: { kind: 'agent', agentId: plan.leadAgentId },
            purpose: 'work',
            attempt: 1,
            provider: item.provider,
            reason: 'initial',
            modelRef: memberModel,
            layers: item.layers,
          }, actor, { rootTaskId: plan.rootTaskId, taskId, agentId: agentIdOf(item), assignmentId }, { cause, corr: plan.planId }));
        }
      }

      for (const asg of openOnRemove) {
        const evidence = evidenceByAsg.get(asg.assignmentId);
        if (evidence === undefined) throw new Error(`缺证据 ${asg.assignmentId}`);
        for (const d of cancellation(asg, 'plan_changed', evidence, actor)) {
          drafts.push({ ...d, cause, corr: plan.planId });
        }
      }

      for (const change of removed) {
        const taskId = plan.taskOf[change.itemId];
        if (taskId === undefined) continue;
        drafts.push(draft('task.cancelled', { taskId, reason: 'plan_changed' }, actor, { rootTaskId: plan.rootTaskId, taskId }, { cause, corr: plan.planId }));
      }

      for (const change of reassigns) {
        if (!change.newAgent) continue;
        const planItem = applied.items.find((i) => plan.taskOf[i.itemId] === change.taskId);
        if (planItem === undefined || planItem.assignee.kind !== 'new') continue;
        if (ctx.world().agents[change.toAgentId] !== undefined) continue;
        const layers = planItem.assignee.layers;
        drafts.push(draft('agent.created', {
          agentId: change.toAgentId,
          name: planItem.assignee.name,
          role: planItem.assignee.role,
          modelRef: planItem.assignee.modelRef,
          avatarRef: avatarFor(planItem.assignee.modelRef, avatars),
          avatarPinned: false,
          origin: 'adhoc',
          fromPlan: { planId: plan.planId, slotKey: planItem.assignee.slotKey },
          layers,
          skills: 'all',
          mcpServers: [],
          providerId: planItem.provider,
          parentAgentId: plan.leadAgentId,
          permissionCeiling: ceiling(layers),
        }, actor, { agentId: change.toAgentId }, { cause, corr: plan.planId }));
      }

      for (const change of updated) {
        const taskId = plan.taskOf[change.itemId];
        const item = applied.items.find((i) => i.itemId === change.itemId);
        if (taskId === undefined || item === undefined) continue;
        const set: {
          title?: TextField; brief?: TextField; expectedOutputs?: PlanItem['expectedOutputs'];
          dependsOn?: TaskId[]; layers?: Layer[]; assigneeAgentId?: AgentId;
        } = {};
        if (change.set.title !== undefined) set.title = item.title;
        if (change.set.brief !== undefined) set.brief = item.brief;
        if (change.set.expectedOutputs !== undefined) set.expectedOutputs = item.expectedOutputs;
        if (change.set.layers !== undefined) set.layers = item.layers;
        if (change.set.dependsOn !== undefined) {
          set.dependsOn = item.dependsOn.map((dep) => {
            const id = plan.taskOf[dep] ?? newTaskIds.get(dep);
            if (id === undefined) throw new Error(`缺依赖任务号 ${dep}`);
            return id;
          });
        }
        if (change.set.assignee !== undefined) {
          const re = reassigns.find((r) => r.taskId === taskId);
          if (re !== undefined) set.assigneeAgentId = re.toAgentId;
        }
        if (Object.keys(set).length === 0) continue;
        drafts.push(draft('task.updated', {
          taskId, planId: plan.planId, revision, set,
        }, actor, { rootTaskId: plan.rootTaskId, taskId }, { cause, corr: plan.planId }));
      }

      for (const change of reassigns) {
        if (!change.viaReassign) continue;
        const reassignedAt = first + drafts.length;
        drafts.push(draft('intervention.reassigned', {
          taskId: change.taskId,
          fromAgentId: change.fromAgentId,
          toAgentId: change.toAgentId,
          carryOver: 'evidence',
          newAgent: change.newAgent,
        }, actor, {}, { cause, corr: plan.planId }));
        if (change.open !== undefined) {
          const evidence = evidenceByAsg.get(change.open.assignmentId);
          if (evidence === undefined) throw new Error(`缺证据 ${change.open.assignmentId}`);
          for (const d of cancellation(change.open, 'reassigned', evidence, actor)) {
            drafts.push({ ...d, cause, corr: plan.planId });
          }
        }
        const task = ctx.world().tasks[change.taskId];
        const item = applied.items.find((i) => plan.taskOf[i.itemId] === change.taskId);
        if (task === undefined || item === undefined) continue;
        const prior = change.open;
        const shouldDispatch = prior !== undefined
          || task.status.value === 'ready'
          || task.status.value === 'running'
          || task.status.value === 'failed'
          || task.status.value === 'stopped';
        if (!shouldDispatch) continue;
        const assignmentId = ctx.deps.ids.next('asg');
        const memberModel = item.assignee.kind === 'new'
          ? item.assignee.modelRef
          : item.assignee.modelRef ?? ctx.world().agents[item.assignee.agentId]?.spec.value.modelRef ?? defaultModel;
        drafts.push(draft('assignment.created', {
          assignmentId,
          taskId: change.taskId,
          assigneeAgentId: change.toAgentId,
          requester: { kind: 'agent', agentId: plan.leadAgentId },
          purpose: 'work',
          attempt: (prior?.attempt ?? task.workCount) + 1,
          provider: item.provider,
          reason: 'reassigned',
          ...(prior === undefined ? {} : { inheritsFrom: prior.assignmentId }),
          trigger: reassignedAt,
          carryOver: 'evidence',
          modelRef: memberModel,
          layers: item.layers,
        }, actor, {
          rootTaskId: plan.rootTaskId, taskId: change.taskId, agentId: change.toAgentId, assignmentId,
        }, { cause, corr: plan.planId }));
      }

      return drafts;
    }, check);
  } catch (error) {
    if (error instanceof OrchestratorFailure) return { ok: false, text: error.message };
    throw error;
  }

  const abort = ctx.deps.abortApprovals;
  if (abort !== undefined) {
    for (const asg of openOnRemove) await abort({ assignmentId: asg.assignmentId }, 'plan_changed');
    for (const asg of openOnReassign) await abort({ assignmentId: asg.assignmentId }, 'reassigned');
  }
  await Promise.all([
    ...openOnRemove.map((asg) => stopRun(ctx, asg.assignmentId, 'plan_changed')),
    ...openOnReassign.map((asg) => stopRun(ctx, asg.assignmentId, 'reassigned')),
  ]);

  return { ok: true, text: `${ACTIVE_OK}（第 ${revision} 版）` };
}

async function stopRun(ctx: Ctx, assignmentId: AssignmentId, reason: StopReason): Promise<void> {
  const live = ctx.runs.get(assignmentId);
  live?.abort.abort(reason);
  await live?.run.stop(reason);
}

/** host.revisePlan: Proposed programme assignment remains pending confirmation; the managed assignment is effective as soon as it begins.*/
export async function hostRevisePlan(ctx: Ctx, job: AssignmentJob, changes: PlanChangeInput[], reason: string): Promise<CollabResult> {
  if (job.purpose === 'plan') return revisePendingByLead(ctx, job, changes, reason);
  return reviseActiveByLead(ctx, job, changes, reason);
}
