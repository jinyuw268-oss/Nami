// Intervention 04b Section 10) and restart (Section 13, 01 Section 9.1): Stop, suspend and continue, retry, finish interrupted.
import type { AssignmentState, TaskState } from '@product/projection';
import type { ActorRef, AgentCreatedData, AgentId, AssignmentCreatedData, AssignmentId, EventDraft, MessageId, StopTarget, TaskId } from '@product/protocol';
import { avatarFor, modelFor, providerConfigs } from './default-agent.js';
import { invalidState, type Ctx } from './core.js';
import { cancellation, draft, interruption, scopeOf, stopRequested, SYSTEM } from './drafts.js';
import { notYet, OrchestratorFailure } from './errors.js';
import { assignmentsOf, isOpen, rootEnded, rootOf, type Check, type World } from './world.js';

const noRoot = (id: TaskId): OrchestratorFailure => new OrchestratorFailure('not_found', `没有根任务 ${id}`);
const TASK_DONE = new Set(['completed', 'failed', 'stopped', 'cancelled']);

/** Stop a task or a task Agent The task is not finished, including the one that hasn't started.04b Section 10.3. Stop the whole mission and stay here.*/
function unfinishedTasks(w: World, rootTaskId: TaskId, target: StopTarget): TaskState[] {
  if (target.kind === 'root') return [];
  return Object.keys(w.tasks).sort().flatMap((id) => {
    const task = w.tasks[id];
    if (task === undefined || task.rootTaskId !== rootTaskId || TASK_DONE.has(task.status.value)) return [];
    if (target.kind === 'task') return task.taskId === target.taskId ? [task] : [];
    return task.assigneeAgentId.value === target.agentId ? [task] : [];
  });
}

export async function stop(ctx: Ctx, target: StopTarget, actor: ActorRef): Promise<void> {
  const world = ctx.world();
  const rootTaskId = target.kind === 'root' ? target.rootTaskId : target.kind === 'task' ? world.tasks[target.taskId]?.rootTaskId : target.rootTaskId;
  if (rootTaskId === undefined) {
    if (target.kind === 'agent') throw notYet('不指定根任务停一个 Agent', 2);
    throw new OrchestratorFailure('not_found', '没有这个任务');
  }
  const pick = (w: World): AssignmentState[] => assignmentsOf(w, rootTaskId).filter((a) => isOpen(a) && (
    target.kind === 'root' || (target.kind === 'task' ? a.taskId === target.taskId : a.assigneeAgentId === target.agentId)));
  const check: Check = (w) => {
    const root = rootOf(w, rootTaskId);
    if (root === undefined) return noRoot(rootTaskId);
    if (rootEnded(root)) return invalidState(`根任务 ${rootTaskId} 已经结束`);
    return target.kind === 'root' || unfinishedTasks(w, rootTaskId, target).length > 0 ? undefined : invalidState('没有可停的委派');
  };
  const victims = pick(world);
  const stopped: EventDraft[] = [];
  if (target.kind === 'root') {
    for (const asg of victims) stopped.push(...cancellation(asg, 'stopped', (await ctx.evidenceOf(asg)).evidence, actor));
    // 04b Section 10: Unfinished sub-missions cancelled, last article of the root mandate.reason Use the contract.stopped_root (task.cancelled Show "Closed".
    const children = Object.keys(world.tasks).sort().flatMap((id) => {
      const task = world.tasks[id];
      if (task === undefined || task.taskId === rootTaskId || task.rootTaskId !== rootTaskId || TASK_DONE.has(task.status.value)) return [];
      return [task];
    });
    for (const task of children) {
      stopped.push(draft('task.cancelled', { taskId: task.taskId, reason: 'stopped_root' }, actor, { rootTaskId, taskId: task.taskId }));
    }
    stopped.push(draft('task.cancelled', { taskId: rootTaskId, reason: 'stopped_root' }, actor, { rootTaskId, taskId: rootTaskId }));
  } else {
    for (const task of unfinishedTasks(world, rootTaskId, target)) {
      const open = victims.filter((asg) => asg.taskId === task.taskId);
      for (const asg of open) stopped.push(...cancellation(asg, 'stopped', (await ctx.evidenceOf(asg)).evidence, actor));
      const assignmentId = open[0]?.assignmentId;
      stopped.push(draft('task.stopped', {
        taskId: task.taskId, by: target.kind, ...(assignmentId === undefined ? {} : { assignmentId }),
      }, actor, { rootTaskId, taskId: task.taskId }));
    }
  }
  await ctx.write([stopRequested(target, actor, rootTaskId), ...stopped], check);
  // The following is a list of the most recent cases of corruption in the country: run.stop The call will not end until the approved call has been approved.
  const abort = ctx.deps.abortApprovals;
  if (abort !== undefined) {
    if (target.kind === 'root') await abort({ rootTaskId }, 'stopped');
    else if (target.kind === 'agent') await abort({ agentId: target.agentId, rootTaskId }, 'stopped');
    else for (const asg of victims) await abort({ assignmentId: asg.assignmentId }, 'stopped');
  }
  await Promise.all(victims.map(async (asg) => {
    const live = ctx.runs.get(asg.assignmentId);
    live?.abort.abort('stopped');
    await live?.run.stop('stopped');
  }));
}

export async function pause(ctx: Ctx, rootTaskId: TaskId, actor: ActorRef): Promise<void> {
  await ctx.write([draft('task.paused', { taskId: rootTaskId, reason: 'user' }, actor, { rootTaskId, taskId: rootTaskId })], (w) => {
    const root = rootOf(w, rootTaskId);
    if (root?.root === undefined) return noRoot(rootTaskId);
    return root.status.value === 'running' && root.root.paused.value === null ? undefined : invalidState(`根任务 ${rootTaskId} 不在进行中`);
  });
  // And stop: cancel approval, and then call it over, and the cycle stops between two steps.
  await ctx.deps.abortApprovals?.({ rootTaskId }, 'paused');
  const live = assignmentsOf(ctx.world(), rootTaskId).flatMap((a) => ctx.runs.get(a.assignmentId) ?? []);
  await Promise.all(live.map((l) => l.run.pause('user')));
}

const LIVE = new Set(['running', 'waiting']);

/** Task name in the system notification: Only normal string titles; modeled titles not read, changed to program entry ()CR-12). */
function plainTitle(task: TaskState): string {
  if (typeof task.title === 'string' && task.title !== '') return task.title;
  return task.planItemId !== undefined && task.planItemId !== '' ? task.planItemId : '子任务';
}

/** The recipient is running or waiting for assignment (04b Section 7: First seat, then mark.*/
function liveAssignment(world: World, rootTaskId: TaskId, agentId: AgentId): AssignmentState | undefined {
  const seat = world.agents[agentId]?.seat.value ?? undefined;
  if (seat !== undefined) {
    const seated = world.assignments[seat];
    if (seated !== undefined && seated.rootTaskId === rootTaskId && LIVE.has(seated.status.value)) return seated;
  }
  return assignmentsOf(world, rootTaskId).find((asg) => asg.assigneeAgentId === agentId && LIVE.has(asg.status.value));
}

/** Cancel Subtask (%1)04b Section 10: Writing of failure or stoppage task.cancelled (reason user Downstream "sucked up" is extrapolated.blockedBy Give. The supervisor has received a system notification.*/
export async function cancelTask(ctx: Ctx, taskId: TaskId, actor: ActorRef): Promise<void> {
  const check = (w: World): ReturnType<Check> => {
    const task = w.tasks[taskId];
    if (task === undefined) return new OrchestratorFailure('not_found', `没有任务 ${taskId}`);
    if (task.root !== undefined) return invalidState('根任务用停止，不走取消子任务');
    const root = rootOf(w, task.rootTaskId);
    if (root === undefined || rootEnded(root)) return invalidState(`根任务 ${task.rootTaskId} 已经结束`);
    return task.status.value === 'failed' || task.status.value === 'stopped'
      ? undefined
      : invalidState(`任务 ${taskId} 是 ${task.status.value}，只有失败或停下的能取消`);
  };
  const task = ctx.world().tasks[taskId];
  const problem = check(ctx.world());
  if (problem !== undefined) throw problem;
  if (task === undefined) throw new OrchestratorFailure('not_found', `没有任务 ${taskId}`);
  const rootTaskId = task.rootTaskId;
  const leadId = rootOf(ctx.world(), rootTaskId)?.root?.leadAgentId;
  const lead = leadId === undefined ? undefined : liveAssignment(ctx.world(), rootTaskId, leadId);
  const messageId: MessageId | undefined = leadId === undefined ? undefined : ctx.deps.ids.next('msg');
  await ctx.write(() => {
    const drafts: EventDraft[] = [
      draft('task.cancelled', { taskId, reason: 'user' }, actor, { rootTaskId, taskId }),
    ];
    if (leadId !== undefined && messageId !== undefined) {
      const text = `《${plainTitle(task)}》已取消`;
      const route = lead?.status.value === 'waiting' ? 'wake' as const : lead !== undefined ? 'next_call' as const : 'held' as const;
      drafts.push(draft('message.sent', {
        messageId, from: { kind: 'system' }, to: { kind: 'agent', agentId: leadId },
        kind: 'notice', summary: text, body: text, route,
      }, SYSTEM, lead === undefined ? { rootTaskId, agentId: leadId } : scopeOf(lead)));
    }
    return drafts;
  }, check);
  if (lead !== undefined && messageId !== undefined && LIVE.has(ctx.world().assignments[lead.assignmentId]?.status.value ?? '')) {
    ctx.runs.get(lead.assignmentId)?.run.notify({ kind: 'message', messageId });
  }
}

/** Continue with these two; the assignment is made by dispatch assignment.resumed. */
export async function resume(ctx: Ctx, rootTaskId: TaskId, actor: ActorRef): Promise<void> {
  await ctx.write([
    draft('intervention.resume_requested', { rootTaskId }, actor, { rootTaskId }),
    draft('task.resumed', { taskId: rootTaskId }, actor, { rootTaskId, taskId: rootTaskId }),
  ], (w) => {
    const root = rootOf(w, rootTaskId);
    if (root?.root === undefined) return noRoot(rootTaskId);
    return root.root.paused.value !== null && !rootEnded(root) ? undefined : invalidState(`根任务 ${rootTaskId} 没有暂停`);
  });
}

/** Try again (04b Section 10: retry_requested It's a model change.agent.updated New assignment to the same file, new assignment.trigger Pointing to the first of the same batch.*/
export async function retry(ctx: Ctx, input: { taskId: TaskId; modelRef?: AssignmentCreatedData['modelRef'] }, actor: ActorRef): Promise<AssignmentId> {
  const { taskId, modelRef } = input;
  const world = ctx.world();
  const problem = retryable(taskId)(world);
  if (problem !== undefined) throw problem;
  const { last, spec } = retryBasis(world, taskId);
  const model = modelFor(world, modelRef ?? spec.modelRef, ctx.deps.models);
  const avatar = modelRef === undefined || spec.avatarPinned ? {} : { avatarRef: avatarFor(modelRef, await providerConfigs(ctx)) };
  const scope = { rootTaskId: last.rootTaskId, taskId, agentId: spec.agentId };
  const assignmentId = ctx.deps.ids.next('asg');
  await ctx.write((first) => [
    draft('intervention.retry_requested', { taskId, agentId: spec.agentId, ...(modelRef === undefined ? {} : { modelRef }) }, actor, scope),
    ...(modelRef === undefined ? [] : [draft('agent.updated', { agentId: spec.agentId, changes: { modelRef, ...avatar } }, actor, { agentId: spec.agentId })]),
    draft('assignment.created', {
      assignmentId, taskId, assigneeAgentId: spec.agentId, requester: last.requester, purpose: 'work', attempt: last.attempt + 1, provider: spec.providerId,
      reason: 'retry', inheritsFrom: last.assignmentId, trigger: first, modelRef: model, layers: spec.layers,
    }, actor, { ...scope, assignmentId }),
  ], retryable(taskId));
  return assignmentId;
}

const retryable = (taskId: TaskId): Check => (w) => {
  const task = w.tasks[taskId];
  if (task === undefined) return new OrchestratorFailure('not_found', `没有任务 ${taskId}`);
  // The submission can retry: who can you send to?TaskState.assigneeAgentId (reassignment and new recruits)
  const status = task.status.value;
  return (status === 'failed' || status === 'stopped') && task.openWork.value === null ? undefined : invalidState(`任务 ${taskId} 是 ${status}，只有失败或停下的能重试`);
};

function retryBasis(world: World, taskId: TaskId): { last: AssignmentState; spec: AgentCreatedData } {
  const rootTaskId = world.tasks[taskId]?.rootTaskId ?? taskId;
  const last = assignmentsOf(world, rootTaskId).filter((a) => a.taskId === taskId && a.purpose === 'work').sort((a, b) => b.attempt - a.attempt)[0];
  const agentId = world.tasks[taskId]?.assigneeAgentId.value;
  const spec = agentId === null || agentId === undefined ? undefined : world.agents[agentId]?.spec.value;
  if (last === undefined || spec === undefined) throw invalidState(`任务 ${taskId} 没有派出过干活委派`);
  return { last, spec };
}

/** 01 Section 9.1 4 Supplementary in the field of stepbooks*/
export function recoverDrafts(ctx: Ctx): Promise<EventDraft[]> {
  return Promise.resolve(interruptionDrafts(ctx.world()));
}

/** Ongoing, pending assignments interrupted and ongoing root assignments suspended (in the case of the United States of America)interrupted); stay in line.*/
export function interruptionDrafts(world: World): EventDraft[] {
  const roots = Object.keys(world.tasks).sort().flatMap((id) => {
    const task = rootOf(world, id);
    return task?.root !== undefined && task.root.paused.value === null && (task.status.value === 'running' || task.status.value === 'planning') ? [task] : [];
  });
  const live = Object.keys(world.assignments).sort().flatMap((id) => {
    const asg = world.assignments[id];
    return asg !== undefined && (asg.status.value === 'running' || asg.status.value === 'waiting') ? [asg] : [];
  });
  return interruption(roots, live);
}
