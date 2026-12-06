// User reassignment (%1)04b Section 10, 10.2: Same writing intervention.reassigned If you have an ongoing assignment, cancel and return it.
// New Agent Time agent.created (Limitation limit)ceilingForNewAgent), missions are in progress or are ready assignment.created.
// Do Not Write task.updated No changes to the programme.intervention.reassigned It's...toAgentId Take.
import type { Orchestrator } from '@product/contracts';
import type { AssignmentState } from '@product/projection';
import type { ActorRef, AgentId, AssignmentId, EventDraft, Layer, ModelRef, PermissionCeiling, TaskId } from '@product/protocol';
import { avatarFor, modelFor, providerConfigs } from './default-agent.js';
import { cancellation, draft } from './drafts.js';
import { OrchestratorFailure } from './errors.js';
import { DEFAULT_CEILING } from './plan.js';
import { invalidState, type Ctx } from './core.js';
import { assignmentsOf, isOpen, rootEnded, rootOf, type Check, type World } from './world.js';

type Input = Parameters<Orchestrator['reassign']>[0];

export async function reassign(ctx: Ctx, input: Input, actor: ActorRef): Promise<AssignmentId | null> {
  const problem = reassignable(input)(ctx.world());
  if (problem !== undefined) throw problem;
  const world = ctx.world();
  const task = world.tasks[input.taskId];
  if (task === undefined) throw new OrchestratorFailure('not_found', `没有任务 ${input.taskId}`);
  const rootTaskId = task.rootTaskId;
  const open = openWork(world, rootTaskId, input.taskId);
  const evidence = open === undefined ? undefined : (await ctx.evidenceOf(open)).evidence;
  const dest = await destination(ctx, world, input, rootTaskId, actor);
  const createdId = dispatchNow(task.status.value) ? ctx.deps.ids.next('asg') : null;
  const prior = open ?? lastWork(world, rootTaskId, input.taskId);

  await ctx.write((first) => {
    const drafts: EventDraft[] = [draft('intervention.reassigned', {
      taskId: input.taskId, fromAgentId: input.fromAgentId, toAgentId: dest.agentId, carryOver: input.carryOver, newAgent: dest.created !== undefined,
    }, actor, {})];
    if (open !== undefined && evidence !== undefined) drafts.push(...cancellation(open, 'reassigned', evidence, actor));
    if (dest.created !== undefined) drafts.push(dest.created);
    if (createdId !== null && prior !== undefined) {
      drafts.push(draft('assignment.created', {
        assignmentId: createdId, taskId: input.taskId, assigneeAgentId: dest.agentId, requester: prior.requester,
        purpose: 'work', attempt: prior.attempt + 1, provider: dest.provider, reason: 'reassigned', inheritsFrom: prior.assignmentId,
        trigger: first, carryOver: input.carryOver, modelRef: dest.modelRef, layers: dest.layers,
      }, actor, { rootTaskId, taskId: input.taskId, agentId: dest.agentId, assignmentId: createdId }));
    }
    return drafts;
  }, reassignable(input));

  if (open !== undefined) {
    await ctx.deps.abortApprovals?.({ assignmentId: open.assignmentId }, 'reassigned');
    const live = ctx.runs.get(open.assignmentId);
    live?.abort.abort('reassigned');
    await live?.run.stop('reassigned');
  }
  return createdId;
}

function reassignable(input: Input): Check {
  return (world) => {
    const task = world.tasks[input.taskId];
    if (task === undefined) return new OrchestratorFailure('not_found', `没有任务 ${input.taskId}`);
    if (task.root !== undefined) return invalidState('根任务不能改派');
    const root = rootOf(world, task.rootTaskId);
    if (root?.root === undefined) return new OrchestratorFailure('not_found', `没有根任务 ${task.rootTaskId}`);
    if (rootEnded(root)) return invalidState(`根任务 ${root.taskId} 已经结束`);
    const status = task.status.value;
    if (status === 'completed' || status === 'cancelled') return invalidState(`任务 ${input.taskId} 是 ${status}，不能改派`);
    if (task.assigneeAgentId.value !== input.fromAgentId) return invalidState('当前负责人已经不是这个人');
    if (task.workCount < 1) return invalidState('还没派出过的任务改负责人是改方案，不是改派');
    const toId = typeof input.to === 'string' ? input.to : undefined;
    if (toId === input.fromAgentId) return invalidState('新负责人和现在是同一个人');
    if (toId !== undefined && (world.agents[toId] === undefined || world.agents[toId]?.archived === true)) {
      return new OrchestratorFailure('not_found', `没有 Agent ${toId}`);
    }
    return undefined;
  };
}

function openWork(world: World, rootTaskId: TaskId, taskId: TaskId): AssignmentState | undefined {
  return assignmentsOf(world, rootTaskId).find((a) => a.taskId === taskId && a.purpose === 'work' && isOpen(a));
}

function lastWork(world: World, rootTaskId: TaskId, taskId: TaskId): AssignmentState | undefined {
  return assignmentsOf(world, rootTaskId)
    .filter((a) => a.taskId === taskId && a.purpose === 'work')
    .sort((a, b) => b.attempt - a.attempt)[0];
}

function dispatchNow(status: string): boolean {
  return status === 'running' || status === 'ready';
}

async function destination(
  ctx: Ctx, world: World, input: Input, rootTaskId: TaskId, actor: ActorRef,
): Promise<{ agentId: AgentId; modelRef: ModelRef; layers: Layer[]; provider: string; created?: EventDraft }> {
  if (typeof input.to === 'string') {
    const spec = world.agents[input.to]?.spec.value;
    if (spec === undefined) throw new OrchestratorFailure('not_found', `没有 Agent ${input.to}`);
    return { agentId: input.to, modelRef: modelFor(world, spec.modelRef, ctx.deps.models), layers: [...spec.layers], provider: spec.providerId };
  }
  const lead = rootOf(world, rootTaskId)?.root?.leadAgentId;
  const agentId = ctx.deps.ids.next('agt');
  const layers = [...input.to.layers];
  const ceiling: PermissionCeiling = ctx.deps.ceilingForNewAgent?.(lead ?? agentId, rootTaskId, layers) ?? DEFAULT_CEILING(layers);
  const created = draft('agent.created', {
    agentId, name: input.to.name, role: input.to.role, modelRef: input.to.modelRef,
    avatarRef: avatarFor(input.to.modelRef, await providerConfigs(ctx)), avatarPinned: false, origin: 'adhoc',
    layers, skills: 'all', mcpServers: [], providerId: 'builtin', permissionCeiling: ceiling,
    ...(lead === undefined ? {} : { parentAgentId: lead }),
  }, actor, { agentId });
  return { agentId, modelRef: input.to.modelRef, layers, provider: 'builtin', created };
}
