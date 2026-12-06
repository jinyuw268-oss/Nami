// Reliance on readiness and dispatch (Landing)04b Section 5.1, 5.2, 5.3; P2-04: Upstream after completion task.ready and assignment.created;writing guard guarantees of non-repetition.
import type { TaskState } from '@product/projection';
import type { EventDraft, Layer, ModelRef, PlanItem, Seq, TaskId } from '@product/protocol';
import { type Ctx } from './core.js';
import { draft, SYSTEM } from './drafts.js';
import { OrchestratorFailure } from './errors.js';
import { rootEnded, rootOf, type Check, type World } from './world.js';

const TERMINAL = new Set(['failed', 'stopped', 'cancelled', 'completed']);

function planItemOf(world: World, task: TaskState): PlanItem | undefined {
  const planId = world.tasks[task.rootTaskId]?.root?.planId;
  if (planId === undefined || task.planItemId === undefined) return undefined;
  return world.plans[planId]?.latest.value.items.find((item) => item.itemId === task.planItemId);
}

function lastUpstreamCompleted(world: World, task: TaskState): Seq | undefined {
  let last: Seq | undefined;
  for (const depId of task.dependsOn.value) {
    const dep = world.tasks[depId];
    if (dep?.status.value !== 'completed') return undefined;
    const seq = dep.status.basis[dep.status.basis.length - 1];
    if (seq !== undefined && (last === undefined || seq > last)) last = seq;
  }
  return last;
}

/** Can you send a job assignment?04b Section 5.2 Presupendums). 5*/
export function dispatchProblem(world: World, taskId: TaskId): OrchestratorFailure | undefined {
  const task = world.tasks[taskId];
  if (task === undefined || task.root !== undefined) {
    return new OrchestratorFailure('not_found', `没有子任务 ${taskId}`);
  }
  const root = rootOf(world, task.rootTaskId);
  if (root?.root === undefined) return new OrchestratorFailure('not_found', `没有根任务 ${task.rootTaskId}`);
  if (rootEnded(root) || root.root.paused.value !== null) {
    return new OrchestratorFailure('precondition_failed', `根任务 ${root.taskId} 暂停中或已结束`);
  }
  const status = task.status.value;
  if (TERMINAL.has(status)) {
    return new OrchestratorFailure('precondition_failed', `任务 ${taskId} 是 ${status}，不能派出`);
  }
  if (status === 'pending') {
    if (task.dependsOn.value.some((dep) => world.tasks[dep]?.status.value !== 'completed')) {
      return new OrchestratorFailure('precondition_failed', `任务 ${taskId} 的依赖还没完成`);
    }
  } else if (status !== 'ready') {
    return new OrchestratorFailure('precondition_failed', `任务 ${taskId} 是 ${status}，不能派出`);
  }
  if (task.openWork.value !== null) {
    return new OrchestratorFailure('precondition_failed', `任务 ${taskId} 已有未结束的干活委派`);
  }
  if (task.assigneeAgentId.value === null) {
    return new OrchestratorFailure('precondition_failed', `任务 ${taskId} 没有负责人`);
  }
  return undefined;
}

function childrenInPlanOrder(world: World): TaskState[] {
  const roots = Object.keys(world.tasks).sort().flatMap((id) => {
    const task = world.tasks[id];
    return task?.root !== undefined ? [task] : [];
  });
  const out: TaskState[] = [];
  const seen = new Set<string>();
  for (const root of roots) {
    const planId = root.root?.planId;
    const plan = planId === undefined ? undefined : world.plans[planId];
    if (plan !== undefined) {
      for (const item of plan.latest.value.items) {
        const taskId = plan.taskOf[item.itemId];
        const task = taskId === undefined ? undefined : world.tasks[taskId];
        if (task === undefined || seen.has(task.taskId)) continue;
        seen.add(task.taskId);
        out.push(task);
      }
    }
    for (const id of Object.keys(world.tasks).sort()) {
      const task = world.tasks[id];
      if (task === undefined || task.root !== undefined || task.rootTaskId !== root.taskId || seen.has(task.taskId)) continue;
      seen.add(task.taskId);
      out.push(task);
    }
  }
  return out;
}

function modelAndLayers(world: World, task: TaskState, agentId: string): { modelRef: ModelRef; layers: Layer[]; provider: string } | undefined {
  const agent = world.agents[agentId];
  const item = planItemOf(world, task);
  const defaultModel = world.defaultModel.value;
  const modelRef = agent?.spec.value.modelRef ?? defaultModel;
  if (modelRef === null || agent === undefined) return undefined;
  return {
    modelRef,
    layers: item?.layers ?? [...agent.spec.value.layers],
    provider: item?.provider ?? agent.spec.value.providerId,
  };
}

function draftsFor(ctx: Ctx, task: TaskState, needReady: boolean, cause: Seq | undefined): EventDraft[] | undefined {
  const world = ctx.world();
  const agentId = task.assigneeAgentId.value;
  if (agentId === null) return undefined;
  const spec = modelAndLayers(world, task, agentId);
  const root = rootOf(world, task.rootTaskId);
  if (spec === undefined || root?.root === undefined) return undefined;
  const assignmentId = ctx.deps.ids.next('asg');
  const lead = root.root.leadAgentId;
  const ready = needReady
    ? [draft('task.ready', { taskId: task.taskId }, SYSTEM, { rootTaskId: task.rootTaskId, taskId: task.taskId }, cause === undefined ? {} : { cause })]
    : [];
  return [
    ...ready,
    draft('assignment.created', {
      assignmentId,
      taskId: task.taskId,
      assigneeAgentId: agentId,
      requester: { kind: 'agent', agentId: lead },
      purpose: 'work',
      attempt: task.workCount + 1,
      provider: spec.provider,
      reason: 'initial',
      modelRef: spec.modelRef,
      layers: spec.layers,
    }, SYSTEM, { rootTaskId: task.rootTaskId, taskId: task.taskId, agentId, assignmentId }, cause === undefined ? {} : { cause }),
  ];
}

/** Sweep it: It's all tied up.pending Write ready and sent; already ready And there's no parting that's not finished.*/
export async function dispatchReady(ctx: Ctx): Promise<void> {
  for (const task of childrenInPlanOrder(ctx.world())) {
    const before = dispatchProblem(ctx.world(), task.taskId);
    if (before !== undefined) continue;
    const live = ctx.world().tasks[task.taskId];
    if (live === undefined) continue;
    const needReady = live.status.value === 'pending';
    const cause = needReady ? lastUpstreamCompleted(ctx.world(), live) : live.status.basis[live.status.basis.length - 1];
    const drafts = draftsFor(ctx, live, needReady, cause);
    if (drafts === undefined) continue;
    const check: Check = (world) => dispatchProblem(world, live.taskId);
    try {
      await ctx.write(drafts, check);
    } catch (error) {
      // Expected failure: other writings were sent first (both upstream) and continue to look at the next mission.
      if (error instanceof OrchestratorFailure) continue;
      throw error;
    }
  }
}
