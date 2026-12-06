// 协作编排读的推算（01 第 7.2 节 WorldState，B 的 projection）：写入前的检查和执行记录里的 guard 都按它判断。
import type { AgentState, AssignmentState, Projected, TaskState, UsedWorkspace, WorldState } from '@product/projection';
import { isPlainObject, type AssignmentId, type TaskId } from '@product/protocol';
import { OrchestratorFailure } from './errors.js';

export type World = Projected<WorldState>;

/** ctx.slot('journal') 的 view() 是 unknown：认得出这几个领域就当作 WorldState（装配时 journal 用的就是同一套推算规则）。 */
export function isWorld(value: unknown): value is World {
  return isPlainObject(value) && isPlainObject(value['tasks']) && isPlainObject(value['assignments']) && isPlainObject(value['agents'])
    && isPlainObject(value['usedWorkspaces']);
}

export type Check = (world: World) => OrchestratorFailure | undefined;

/** 写入时的前提检查：不满足就整批放弃，原因写进 JournalAppendError.message（01 第 6.5 节）。 */
export function guardOf(check: Check): (state: unknown) => true | { reject: string } {
  return (state) => {
    if (!isWorld(state)) return { reject: '执行记录的推算不是 WorldState' };
    const problem = check(state);
    return problem === undefined ? true : { reject: problem.message };
  };
}

const LIVE: ReadonlySet<string> = new Set(['queued', 'running', 'waiting', 'interrupted']);
const ROOT_ENDED: ReadonlySet<string> = new Set(['completed', 'cancelled']);

export const isOpen = (asg: AssignmentState): boolean => LIVE.has(asg.status.value);
export const rootEnded = (task: TaskState): boolean => ROOT_ENDED.has(task.status.value);

export function rootOf(world: World, taskId: string): TaskState | undefined {
  const task = world.tasks[taskId];
  return task?.root === undefined ? undefined : task;
}

export function needRoot(world: World, taskId: TaskId): TaskState {
  const task = rootOf(world, taskId);
  if (task === undefined) throw new OrchestratorFailure('not_found', `没有根任务 ${taskId}`);
  return task;
}

/** 按委派标识排序的这个根任务的委派。 */
export function assignmentsOf(world: World, rootTaskId: TaskId): AssignmentState[] {
  return Object.keys(world.assignments).sort().flatMap((id) => {
    const asg = world.assignments[id];
    return asg !== undefined && asg.rootTaskId === rootTaskId ? [asg] : [];
  });
}

export function assignmentOf(world: World, id: AssignmentId): AssignmentState | undefined {
  return world.assignments[id];
}

export function agentOf(world: World, agentId: string): AgentState | undefined {
  return world.agents[agentId];
}

/** 正占着席位、且计入并行上限的委派个数（全部根任务；04b 第 5.2 节第 3 条：拟方案与统筹不计入）。 */
export function seatsTaken(world: World): number {
  return Object.keys(world.agents).filter((id) => {
    const seat = world.agents[id]?.seat.value;
    if (seat === undefined || seat === null) return false;
    const asg = world.assignments[seat];
    return asg !== undefined && countsTowardParallel(world, asg);
  }).length;
}

/** 拟方案、plan_first 的统筹委派不计入并行上限（04b 第 5.2 节）；solo 根任务上的干活委派仍计入。 */
export function countsTowardParallel(world: World, asg: AssignmentState): boolean {
  if (asg.purpose === 'plan') return false;
  if (asg.purpose !== 'work') return false;
  if (asg.taskId !== asg.rootTaskId) return true;
  return world.tasks[asg.rootTaskId]?.root?.start !== 'plan_first';
}

/** 04b 第 14 节 listUsedWorkspaces：按 lastUsedAt 从新到旧，同值按 path 排。 */
export function usedWorkspaces(world: World): UsedWorkspace[] {
  return Object.keys(world.usedWorkspaces).sort().flatMap((path) => {
    const used = world.usedWorkspaces[path];
    return used === undefined ? [] : [used];
  }).sort((a, b) => b.lastUsedAt - a.lastUsedAt || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
