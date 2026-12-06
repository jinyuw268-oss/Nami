// Proposed programme and confirmation (P)04b Section 4.1, 4.2; P2-03): propose_plan; confirm/revise/discard Write down before work starts.
import type { AssignmentJob, CollabResult, ModelSummary, StopReason } from '@product/contracts';
import type { AssignmentState, PlanState } from '@product/projection';
import type {
  ActorRef, AgentId, AssignmentId, EventDraft, Layer, ModelRef, ModelText, PermissionCeiling, PlanChange, PlanItem, PlanItemInput, PlanId,
  Seq, TaskId, TextField, WaitId,
} from '@product/protocol';
import { expandAttachmentRefs } from './attachments.js';
import { running, type Ctx } from './core.js';
import { avatarFor, providerConfigs } from './default-agent.js';
import { cancellation, draft, reported, said, scopeOf, SYSTEM } from './drafts.js';
import { OrchestratorFailure } from './errors.js';
import { assignmentsOf, isOpen, type Check, type World } from './world.js';

const OK = '方案已提交，等用户确认';
const MAX_ITEMS = 20;
const MAX_NEW = 8;
const sameModel = (a: ModelRef, b: ModelRef): boolean => a.providerId === b.providerId && a.modelId === b.modelId;
export const DEFAULT_CEILING = (layers: readonly Layer[]): PermissionCeiling => (
  { maxMode: 'workspace_auto', layers: [...layers], apps: 'any', mcpServers: 'any' }
);

export function asModelText(value: TextField): ModelText {
  return typeof value === 'string' ? said(value) : value;
}

function modelTextFields(item: PlanItemInput): PlanItem {
  const assignee = item.assignee.kind === 'new'
    ? {
      ...item.assignee,
      name: asModelText(item.assignee.name),
      role: { title: asModelText(item.assignee.role.title), duties: asModelText(item.assignee.role.duties) },
    }
    : item.assignee;
  return {
    itemId: item.itemId,
    title: asModelText(item.title),
    brief: asModelText(item.brief),
    assignee,
    layers: item.layers,
    dependsOn: item.dependsOn,
    expectedOutputs: item.expectedOutputs.map((o) => ({ ...o, name: asModelText(o.name) })),
    provider: item.provider ?? 'builtin',
    ...(item.sites === undefined ? {} : { sites: item.sites }),
    ...(item.userAttachments === undefined ? {} : { userAttachments: item.userAttachments }),
  };
}

function asPlanItem(item: PlanItemInput): PlanItem {
  return { ...item, provider: item.provider ?? 'builtin', expectedOutputs: item.expectedOutputs };
}

function hasCycle(items: readonly PlanItemInput[]): boolean {
  const ids = new Set(items.map((i) => i.itemId));
  const edges = new Map(items.map((i) => [i.itemId, i.dependsOn.filter((d) => ids.has(d))]));
  const state = new Map<string, 0 | 1 | 2>();
  const visit = (id: string): boolean => {
    const s = state.get(id) ?? 0;
    if (s === 1) return true;
    if (s === 2) return false;
    state.set(id, 1);
    for (const next of edges.get(id) ?? []) if (visit(next)) return true;
    state.set(id, 2);
    return false;
  };
  return [...ids].some(visit);
}

function modelOf(models: (() => readonly ModelSummary[]) | undefined, ref: ModelRef): ModelSummary | undefined {
  return models?.().find((m) => sameModel(m.ref, ref));
}

function assigneeModel(world: World, item: PlanItemInput, lead: AgentId): ModelRef | null {
  if (item.assignee.kind === 'new') return item.assignee.modelRef;
  const agent = world.agents[item.assignee.agentId];
  if (agent === undefined || agent.archived || item.assignee.agentId === lead) return null;
  return item.assignee.modelRef ?? agent.spec.value.modelRef ?? world.defaultModel.value;
}

export function checkItems(ctx: Ctx, items: readonly PlanItemInput[], lead: AgentId, rootTaskId: string): string[] {
  const problems: string[] = [];
  if (items.length < 1 || items.length > MAX_ITEMS) problems.push(`方案项须 1 至 ${MAX_ITEMS} 项，现在是 ${items.length} 项`);
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.itemId)) problems.push(`itemId「${item.itemId}」重复`);
    seen.add(item.itemId);
  }
  for (const item of items) {
    for (const dep of item.dependsOn) {
      if (!seen.has(dep)) problems.push(`项「${item.itemId}」依赖了方案里没有的「${dep}」`);
    }
    const keys = new Set<string>();
    for (const out of item.expectedOutputs) {
      if (keys.has(out.key)) problems.push(`项「${item.itemId}」的产出 key「${out.key}」重复`);
      keys.add(out.key);
    }
    if (item.expectedOutputs.length < 1) problems.push(`项「${item.itemId}」至少要有一个预期产出`);
  }
  if (items.length > 0 && hasCycle(items)) problems.push('方案项的依赖有环');

  const newSlots = new Set<string>();
  for (const item of items) {
    if (item.assignee.kind === 'existing') {
      const agent = ctx.world().agents[item.assignee.agentId];
      if (item.assignee.agentId === lead) problems.push(`项「${item.itemId}」不能派给主管自己`);
      else if (agent === undefined || agent.archived) problems.push(`项「${item.itemId}」的负责人 ${item.assignee.agentId} 不存在或已归档`);
    } else {
      if (newSlots.has(item.assignee.slotKey)) problems.push(`新 Agent 的 slotKey「${item.assignee.slotKey}」重复`);
      newSlots.add(item.assignee.slotKey);
      const summary = modelOf(ctx.deps.models, item.assignee.modelRef);
      if (summary === undefined) problems.push(`项「${item.itemId}」指定的模型未配置`);
      else if (!summary.ready) problems.push(`项「${item.itemId}」指定的模型现在不可用`);
    }
    const needsSight = item.layers.includes('desktop' as Layer) || (item.assignee.kind === 'new' && item.assignee.layers.includes('desktop'));
    if (needsSight) {
      const ref = assigneeModel(ctx.world(), item, lead);
      const images = ref === null ? null : modelOf(ctx.deps.models, ref)?.images;
      if (images !== true) problems.push(`项「${item.itemId}」要用第三层，负责人的模型必须能看图`);
    }
    const provider = item.provider ?? 'builtin';
    if (ctx.deps.providers()[provider] === undefined) problems.push(`项「${item.itemId}」的提供者「${provider}」不存在`);
    if (item.sites !== undefined && item.sites.length > 0) {
      const checked = ctx.deps.validateSites?.(item.sites);
      if (checked === undefined) problems.push(`项「${item.itemId}」的网站校验未接线`);
      else problems.push(...checked.problems.map((p) => `项「${item.itemId}」${p}`));
    }
    const attachments = item.userAttachments ?? [];
    if (attachments.length > 0) {
      const rootExtra = ctx.world().tasks[rootTaskId]?.root as { userAttachments?: Record<string, unknown> } | undefined;
      const known = new Set(Object.keys(rootExtra?.userAttachments ?? {}));
      for (const ref of attachments) {
        if (!known.has(ref)) problems.push(`项「${item.itemId}」的附件「${ref}」不在这个根任务里`);
      }
    }
  }
  if (newSlots.size > MAX_NEW) problems.push(`新 Agent 不超过 ${MAX_NEW} 个，现在是 ${newSlots.size} 个`);
  return problems;
}

export function awaitingPlan(world: World, rootTaskId: string): PlanState | undefined {
  return Object.values(world.plans).find((p) => p?.rootTaskId === rootTaskId && p.status.value === 'awaiting_confirmation');
}

function needPending(world: World, planId: PlanId): PlanState {
  const plan = world.plans[planId];
  if (plan === undefined) throw new OrchestratorFailure('not_found', `没有方案 ${planId}`);
  if (plan.status.value !== 'awaiting_confirmation') {
    throw new OrchestratorFailure('precondition_failed', '方案不在待确认', {
      domain: 'plan.not_pending', current: { status: plan.status.value },
    });
  }
  return plan;
}

function needRevision(plan: PlanState, revision: number): void {
  if (plan.latest.value.revision !== revision) {
    throw new OrchestratorFailure('precondition_failed', '方案刚被改过，请刷新', {
      domain: 'plan.revision_mismatch', current: { revision: plan.latest.value.revision },
    });
  }
}

function planAssignment(world: World, rootTaskId: TaskId): AssignmentState | undefined {
  return assignmentsOf(world, rootTaskId).find((a) => a.purpose === 'plan' && isOpen(a));
}

async function stopRun(ctx: Ctx, assignmentId: AssignmentId, reason: StopReason): Promise<void> {
  const live = ctx.runs.get(assignmentId);
  live?.abort.abort(reason);
  await live?.run.stop(reason);
}

export function applyChanges(items: readonly PlanItem[], changes: readonly PlanChange[]): { items: PlanItem[]; problems: string[] } {
  const problems: string[] = [];
  let next = items.map((i) => ({ ...i, dependsOn: [...i.dependsOn], expectedOutputs: [...i.expectedOutputs], layers: [...i.layers] }));
  for (const change of changes) {
    if (change.op === 'add') {
      if (next.some((i) => i.itemId === change.item.itemId)) problems.push(`itemId「${change.item.itemId}」重复`);
      else next.push(asPlanItem(change.item));
      continue;
    }
    const index = next.findIndex((i) => i.itemId === change.itemId);
    if (index < 0) {
      problems.push(`方案里没有项「${change.itemId}」`);
      continue;
    }
    if (change.op === 'remove') {
      next = next.filter((i) => i.itemId !== change.itemId);
      continue;
    }
    const cur = next[index];
    if (cur === undefined) {
      problems.push(`方案里没有项「${change.itemId}」`);
      continue;
    }
    const set = change.set;
    next[index] = {
      ...cur,
      ...(set.title === undefined ? {} : { title: set.title }),
      ...(set.brief === undefined ? {} : { brief: set.brief }),
      ...(set.assignee === undefined ? {} : { assignee: set.assignee }),
      ...(set.layers === undefined ? {} : { layers: set.layers }),
      ...(set.dependsOn === undefined ? {} : { dependsOn: set.dependsOn }),
      ...(set.expectedOutputs === undefined ? {} : { expectedOutputs: set.expectedOutputs }),
      ...(set.sites === undefined ? {} : { sites: set.sites }),
      ...(set.provider === undefined ? {} : { provider: set.provider }),
      ...(set.userAttachments === undefined ? {} : { userAttachments: set.userAttachments }),
      itemId: cur.itemId,
      provider: set.provider ?? cur.provider,
    };
  }
  return { items: next, problems };
}

export async function proposePlan(ctx: Ctx, job: AssignmentJob, items: readonly PlanItemInput[], rationale: string): Promise<CollabResult> {
  const asg = ctx.need(job.assignmentId);
  if (asg.purpose !== 'plan' || asg.taskId !== asg.rootTaskId) {
    return { ok: false, text: '只有拟方案委派能提出方案。' };
  }
  const root = ctx.world().tasks[asg.rootTaskId];
  if (root?.root === undefined || root.status.value !== 'planning') {
    return { ok: false, text: '根任务不在拟方案中，不能提方案。' };
  }
  const lead = root.root.leadAgentId;
  const problems = checkItems(ctx, items, lead, asg.rootTaskId);
  if (problems.length > 0) return { ok: false, text: '方案没有通过检查：', problems };
  const normalized = items.map(modelTextFields);
  const existing = awaitingPlan(ctx.world(), asg.rootTaskId);
  const actor = { kind: 'agent' as const, agentId: job.agent.agentId };
  try {
    if (existing === undefined) {
      const planId = ctx.deps.ids.next('pln') as PlanId;
      await ctx.write([draft('plan.proposed', {
        planId, rootTaskId: asg.rootTaskId, revision: 1, items: normalized, rationale: asModelText(rationale),
      }, actor, scopeOf(asg), { corr: planId })], running(job.assignmentId));
      return { ok: true, text: OK, yield: { on: { kind: 'plan_confirmation', planId } } };
    }
    const base = existing.latest.value.revision;
    await ctx.write([draft('plan.revised', {
      planId: existing.planId, revision: base + 1, base, changes: [], items: normalized, reason: asModelText(rationale),
    }, actor, scopeOf(asg), { corr: existing.planId })], running(job.assignmentId));
    return { ok: true, text: OK, yield: { on: { kind: 'plan_confirmation', planId: existing.planId } } };
  } catch (error) {
    if (error instanceof OrchestratorFailure) return { ok: false, text: error.message };
    throw error;
  }
}

export async function revisePlan(ctx: Ctx, planId: PlanId, baseRevision: number, changes: PlanChange[], actor: ActorRef): Promise<number> {
  const plan = needPending(ctx.world(), planId);
  needRevision(plan, baseRevision);
  const root = ctx.world().tasks[plan.rootTaskId];
  if (root?.root === undefined || root.status.value !== 'planning') {
    throw new OrchestratorFailure('precondition_failed', '根任务不在拟方案中', { domain: 'task.invalid_state' });
  }
  const applied = applyChanges(plan.latest.value.items, changes);
  if (applied.problems.length > 0) throw new OrchestratorFailure('invalid', applied.problems.join('；'), { problems: applied.problems });
  const problems = checkItems(ctx, applied.items, plan.leadAgentId, plan.rootTaskId);
  if (problems.length > 0) throw new OrchestratorFailure('invalid', '方案没有通过检查：', { problems });
  const revision = baseRevision + 1;
  const check: Check = (world) => {
    const now = world.plans[planId];
    if (now === undefined) return new OrchestratorFailure('not_found', `没有方案 ${planId}`);
    if (now.status.value !== 'awaiting_confirmation') {
      return new OrchestratorFailure('precondition_failed', '方案不在待确认', { domain: 'plan.not_pending', current: { status: now.status.value } });
    }
    if (now.latest.value.revision !== baseRevision) {
      return new OrchestratorFailure('precondition_failed', '方案刚被改过，请刷新', {
        domain: 'plan.revision_mismatch', current: { revision: now.latest.value.revision },
      });
    }
    return undefined;
  };
  await ctx.write([draft('plan.revised', {
    planId, revision, base: baseRevision, changes, items: applied.items,
  }, actor, {}, { corr: planId })], check);
  return revision;
}

export async function confirmPlan(ctx: Ctx, planId: PlanId, revision: number, actor: ActorRef): Promise<void> {
  const plan = needPending(ctx.world(), planId);
  needRevision(plan, revision);
  const root = ctx.world().tasks[plan.rootTaskId];
  if (root?.root === undefined || root.status.value !== 'planning') {
    throw new OrchestratorFailure('precondition_failed', '根任务不在拟方案中', { domain: 'task.invalid_state' });
  }
  const items = plan.latest.value.items;
  const problems = checkItems(ctx, items, plan.leadAgentId, plan.rootTaskId);
  if (problems.length > 0) throw new OrchestratorFailure('precondition_failed', '方案没有通过检查：', { problems });
  const asg = planAssignment(ctx.world(), plan.rootTaskId);
  if (asg === undefined) throw new OrchestratorFailure('precondition_failed', '没有进行中的拟方案委派', { domain: 'task.invalid_state' });
  const { evidence } = await ctx.evidenceOf(asg);
  const avatars = await providerConfigs(ctx);
  const lead = plan.leadAgentId;
  const slotAgents = new Map<string, AgentId>();
  const newItems = items.filter((i) => i.assignee.kind === 'new')
    .slice()
    .sort((a, b) => (a.assignee.kind === 'new' && b.assignee.kind === 'new' ? a.assignee.slotKey.localeCompare(b.assignee.slotKey) : 0));
  for (const item of newItems) {
    if (item.assignee.kind !== 'new') continue;
    if (!slotAgents.has(item.assignee.slotKey)) slotAgents.set(item.assignee.slotKey, ctx.deps.ids.next('agt'));
  }
  const agentIdOf = (item: PlanItem): AgentId => {
    if (item.assignee.kind === 'existing') return item.assignee.agentId;
    const id = slotAgents.get(item.assignee.slotKey);
    if (id === undefined) throw new Error(`缺 slot ${item.assignee.slotKey}`);
    return id;
  };
  const taskIds = new Map<string, TaskId>();
  for (const item of items) taskIds.set(item.itemId, ctx.deps.ids.next('tsk'));
  const leadWorkId = ctx.deps.ids.next('asg');
  const wait = Object.entries(ctx.world().agents[lead]?.waits ?? {}).find(([, w]) => (
    w.on.kind === 'plan_confirmation' && w.on.planId === planId && w.assignmentId === asg.assignmentId
  ));
  const waitId = wait === undefined ? undefined : wait[0] as WaitId;
  const ceiling = (layers: readonly Layer[]): PermissionCeiling => (
    ctx.deps.ceilingForNewAgent?.(lead, plan.rootTaskId, [...layers]) ?? DEFAULT_CEILING(layers)
  );
  const defaultModel = ctx.world().defaultModel.value;
  if (defaultModel === null) {
    throw new OrchestratorFailure('precondition_failed', '还没有设默认模型', { domain: 'default_model_not_set' });
  }
  const check: Check = (world) => {
    const now = world.plans[planId];
    if (now === undefined) return new OrchestratorFailure('not_found', `没有方案 ${planId}`);
    if (now.status.value !== 'awaiting_confirmation' || now.latest.value.revision !== revision) {
      return now.status.value !== 'awaiting_confirmation'
        ? new OrchestratorFailure('precondition_failed', '方案不在待确认', { domain: 'plan.not_pending', current: { status: now.status.value } })
        : new OrchestratorFailure('precondition_failed', '方案刚被改过，请刷新', {
          domain: 'plan.revision_mismatch', current: { revision: now.latest.value.revision },
        });
    }
    const rootNow = world.tasks[plan.rootTaskId];
    if (rootNow?.root === undefined || rootNow.status.value !== 'planning') {
      return new OrchestratorFailure('precondition_failed', '根任务不在拟方案中', { domain: 'task.invalid_state' });
    }
    return planAssignment(world, plan.rootTaskId)?.assignmentId === asg.assignmentId
      ? undefined
      : new OrchestratorFailure('precondition_failed', '没有进行中的拟方案委派', { domain: 'task.invalid_state' });
  };
  const leadSpec = ctx.world().agents[lead]?.spec.value;
  if (leadSpec === undefined) throw new OrchestratorFailure('not_found', `没有主管 ${lead}`);

  await ctx.write((first: Seq): EventDraft[] => {
    const cause = first;
    const drafts: EventDraft[] = [
      draft('plan.confirmed', { planId, revision, by: 'user' }, actor, {}, { corr: planId }),
    ];
    for (const item of newItems) {
      if (item.assignee.kind !== 'new') continue;
      const agentId = agentIdOf(item);
      const layers = item.assignee.layers;
      drafts.push(draft('agent.created', {
        agentId,
        name: item.assignee.name,
        role: item.assignee.role,
        modelRef: item.assignee.modelRef,
        avatarRef: avatarFor(item.assignee.modelRef, avatars),
        avatarPinned: false,
        origin: 'adhoc',
        fromPlan: { planId, slotKey: item.assignee.slotKey },
        layers,
        skills: 'all',
        mcpServers: [],
        providerId: item.provider,
        parentAgentId: lead,
        permissionCeiling: ceiling(layers),
      }, actor, { agentId }, { cause, corr: planId }));
    }
    for (const item of items) {
      if (item.assignee.kind !== 'existing' || item.assignee.modelRef === undefined) continue;
      const agentId = item.assignee.agentId;
      drafts.push(draft('agent.updated', {
        agentId, changes: { modelRef: item.assignee.modelRef, avatarRef: avatarFor(item.assignee.modelRef, avatars) },
      }, actor, { agentId }, { cause, corr: planId }));
    }
    for (const item of items) {
      const taskId = taskIds.get(item.itemId);
      if (taskId === undefined) throw new Error(`缺任务号 ${item.itemId}`);
      const dependsOn: TaskId[] = [];
      for (const dep of item.dependsOn) {
        const depId = taskIds.get(dep);
        if (depId === undefined) throw new Error(`缺依赖任务号 ${dep}`);
        dependsOn.push(depId);
      }
      const userAttachments = expandAttachmentRefs(ctx.world().tasks[plan.rootTaskId]?.root?.userAttachments, item.userAttachments);
      drafts.push(draft('task.created', {
        taskId,
        parentId: plan.rootTaskId,
        title: item.title,
        brief: item.brief,
        planId,
        planItemId: item.itemId,
        revision,
        assigneeAgentId: agentIdOf(item),
        dependsOn,
        expectedOutputs: item.expectedOutputs,
        layers: item.layers,
        provider: item.provider,
        ...(userAttachments === undefined ? {} : { userAttachments }),
      }, actor, { rootTaskId: plan.rootTaskId, taskId }, {
        cause, corr: planId, ...(userAttachments === undefined ? {} : { blobs: userAttachments.map((att) => att.blob) }),
      }));
    }
    for (const item of items) {
      if (item.dependsOn.length > 0) continue;
      const taskId = taskIds.get(item.itemId);
      if (taskId === undefined) throw new Error(`缺任务号 ${item.itemId}`);
      drafts.push(draft('task.ready', { taskId }, SYSTEM, { rootTaskId: plan.rootTaskId, taskId }, { cause, corr: planId }));
      const assignmentId = ctx.deps.ids.next('asg');
      const memberModel = item.assignee.kind === 'new'
        ? item.assignee.modelRef
        : item.assignee.modelRef ?? ctx.world().agents[item.assignee.agentId]?.spec.value.modelRef ?? defaultModel;
      drafts.push(draft('assignment.created', {
        assignmentId,
        taskId,
        assigneeAgentId: agentIdOf(item),
        requester: { kind: 'agent', agentId: lead },
        purpose: 'work',
        attempt: 1,
        provider: item.provider,
        reason: 'initial',
        modelRef: memberModel,
        layers: item.layers,
      }, actor, { rootTaskId: plan.rootTaskId, taskId, agentId: agentIdOf(item), assignmentId }, { cause, corr: planId }));
    }
    if (waitId !== undefined) {
      drafts.push(draft('agent.waiting_ended', {
        agentId: lead, waitId, outcome: 'closed',
      }, actor, scopeOf(asg), { cause, corr: planId }));
    }
    drafts.push(
      draft('assignment.completed', { assignmentId: asg.assignmentId, artifacts: [], via: 'plan_confirmed' }, actor, scopeOf(asg), { cause, corr: planId }),
      { ...reported(asg, 'completed', evidence, actor, { summary: said('方案已确认') }), cause, corr: planId },
      draft('assignment.created', {
        assignmentId: leadWorkId,
        taskId: plan.rootTaskId,
        assigneeAgentId: lead,
        requester: { kind: 'user' },
        purpose: 'work',
        attempt: 1,
        provider: leadSpec.providerId,
        reason: 'initial',
        modelRef: leadSpec.modelRef ?? defaultModel,
        layers: leadSpec.layers,
      }, actor, { rootTaskId: plan.rootTaskId, taskId: plan.rootTaskId, agentId: lead, assignmentId: leadWorkId }, { cause, corr: planId }),
    );
    return drafts;
  }, check);

  await stopRun(ctx, asg.assignmentId, 'stopped');
}

export async function discardPlan(ctx: Ctx, planId: PlanId, actor: ActorRef): Promise<void> {
  const plan = needPending(ctx.world(), planId);
  const root = ctx.world().tasks[plan.rootTaskId];
  if (root?.root === undefined || root.status.value !== 'planning') {
    throw new OrchestratorFailure('precondition_failed', '根任务不在拟方案中', { domain: 'task.invalid_state' });
  }
  const asg = planAssignment(ctx.world(), plan.rootTaskId);
  if (asg === undefined) throw new OrchestratorFailure('precondition_failed', '没有进行中的拟方案委派', { domain: 'task.invalid_state' });
  const { evidence } = await ctx.evidenceOf(asg);
  const revision = plan.latest.value.revision;
  const check: Check = (world) => {
    const now = world.plans[planId];
    if (now === undefined) return new OrchestratorFailure('not_found', `没有方案 ${planId}`);
    if (now.status.value !== 'awaiting_confirmation') {
      return new OrchestratorFailure('precondition_failed', '方案不在待确认', { domain: 'plan.not_pending', current: { status: now.status.value } });
    }
    return planAssignment(world, plan.rootTaskId)?.assignmentId === asg.assignmentId
      ? undefined
      : new OrchestratorFailure('precondition_failed', '没有进行中的拟方案委派', { domain: 'task.invalid_state' });
  };
  await ctx.write([
    draft('plan.discarded', { planId, revision }, actor, {}, { corr: planId }),
    ...cancellation(asg, 'parent_cancelled', evidence, actor),
    draft('task.cancelled', { taskId: plan.rootTaskId, reason: 'plan_discarded' }, actor, { rootTaskId: plan.rootTaskId, taskId: plan.rootTaskId }),
  ], check);
  await stopRun(ctx, asg.assignmentId, 'parent_cancelled');
}
